'use client';

import { useEffect, useState } from 'react';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import { Bold, Italic, Heading2, List, ListOrdered, Quote, Image as ImageIcon } from 'lucide-react';
import { validateTipTapContent } from '@/lib/tiptap-validation';
import { useToast } from '@/components/ui/Toast';

export function DailyPopupTab({ classId }: { classId: string }) {
  const { toast } = useToast();
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [isImageUploading, setIsImageUploading] = useState(false);
  // toolbar active state 갱신을 위한 force-render
  const [, forceRender] = useState(0);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit,
      Image.configure({ inline: false, allowBase64: false }),
      Placeholder.configure({ placeholder: '오늘의 공지·과제·일정을 작성하세요…' }),
    ],
    content: { type: 'doc', content: [{ type: 'paragraph' }] },
    editorProps: {
      attributes: {
        class: 'daily-popup-editor focus:outline-none',
      },
    },
    onSelectionUpdate: () => forceRender((v) => v + 1),
    onTransaction: () => forceRender((v) => v + 1),
  });

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await fetch(`/api/v1/classes/${classId}/daily-popup`);
        const json = await res.json();
        if (cancelled || !editor) return;
        if (!res.ok) throw new Error(json?.error?.message ?? `불러오기 실패 (${res.status})`);
        if (json.data.popup) {
          setEnabled(json.data.popup.enabled);
          editor.commands.setContent(json.data.popup.contentJson);
        } else {
          setEnabled(false);
          editor.commands.setContent({ type: 'doc', content: [{ type: 'paragraph' }] });
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '데이터 불러오기 실패';
        toast(msg, 'error');
        setLoadError(true);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [classId, editor, toast]);

  async function onAddImage(file: File) {
    setIsImageUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch(`/api/v1/classes/${classId}/daily-popup/image`, { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok) {
        toast(json?.error?.message ?? '이미지 업로드 실패', 'error');
        return;
      }
      editor?.chain().focus().setImage({ src: json.data.url }).run();
      toast('이미지가 삽입되었습니다', 'success');
    } finally {
      setIsImageUploading(false);
    }
  }

  async function onSave() {
    if (!editor) return;
    const content = editor.getJSON();
    const v = validateTipTapContent(content, { maxTextLength: 5000, maxImages: 5 });
    if (!v.ok) {
      const reasons: Record<string, string> = {
        NOT_A_DOC: '문서 구조 오류',
        INVALID_NODE_TYPE: '허용되지 않은 노드',
        INVALID_MARK_TYPE: '허용되지 않은 서식',
        TEXT_TOO_LONG: '본문이 5000자를 초과합니다',
        TOO_MANY_IMAGES: '이미지는 최대 5장까지',
        TOO_DEEP: '문서 깊이가 너무 깊습니다',
      };
      toast(reasons[v.reason] ?? v.reason, 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/daily-popup`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled, contentJson: content }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        toast(j?.error?.message ?? '저장 실패', 'error');
      } else {
        toast('저장되었습니다', 'success');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex h-full flex-col gap-4">
      <label className="flex items-center gap-2 text-sm text-hover-foreground">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => setEnabled(e.target.checked)}
          className="h-4 w-4 rounded border-control-strong bg-surface-panel text-orange-500 focus:ring-1 focus:ring-orange-500 focus:ring-offset-0"
        />
        활성화 (해제 시 학생에게 노출되지 않음)
      </label>

      {editor && <Toolbar editor={editor} onPickImage={onAddImage} imageUploading={isImageUploading} />}

      <EditorContent editor={editor} />

      <div className="flex justify-end border-t border-control/50 pt-4">
        <button
          onClick={onSave}
          disabled={saving || loadError || isImageUploading}
          title={loadError ? '데이터 불러오기에 실패해 저장할 수 없습니다' : undefined}
          className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {saving ? '저장 중…' : '변경사항 저장'}
        </button>
      </div>
    </div>
  );
}

function Toolbar({ editor, onPickImage, imageUploading }: { editor: Editor; onPickImage: (file: File) => void; imageUploading: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-0.5 rounded-lg bg-surface-panel p-1">
      <ToolbarButton active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()} label="굵게">
        <Bold size={15} />
      </ToolbarButton>
      <ToolbarButton active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()} label="기울임">
        <Italic size={15} />
      </ToolbarButton>
      <ToolbarButton active={editor.isActive('heading', { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} label="제목 2">
        <Heading2 size={15} />
      </ToolbarButton>
      <span className="mx-1 h-5 w-px bg-control/60" />
      <ToolbarButton active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()} label="글머리 기호">
        <List size={15} />
      </ToolbarButton>
      <ToolbarButton active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()} label="번호 매기기">
        <ListOrdered size={15} />
      </ToolbarButton>
      <ToolbarButton active={editor.isActive('blockquote')} onClick={() => editor.chain().focus().toggleBlockquote().run()} label="인용">
        <Quote size={15} />
      </ToolbarButton>
      <span className="mx-1 h-5 w-px bg-control/60" />
      <label
        className={`flex h-8 w-8 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors ${imageUploading ? 'cursor-not-allowed opacity-50' : 'hover:bg-control hover:text-foreground-strong'}`}
        title="이미지"
        aria-label="이미지 추가"
      >
        <ImageIcon size={15} />
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          disabled={imageUploading}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onPickImage(f);
            e.target.value = '';
          }}
        />
      </label>
    </div>
  );
}

function ToolbarButton({
  active,
  onClick,
  label,
  children,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-pressed={active}
      className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
        active ? 'bg-orange-500/20 text-orange-700 dark:text-orange-200' : 'text-muted-foreground hover:bg-control hover:text-foreground-strong'
      }`}
    >
      {children}
    </button>
  );
}
