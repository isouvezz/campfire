'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditor, EditorContent, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { Bold, Italic, Heading2, List, ListOrdered, Quote, X } from 'lucide-react';
import type { AutoMessageDto, ChannelDto } from '@campfire/shared';
import { tiptapToMarkdown } from '@/lib/tiptap-to-markdown';
import { useToast } from '@/components/ui/Toast';
import { toCron, fromCron, formatSchedule, type ScheduleValue } from './_lib';
import { ScheduleInput } from './ScheduleInput';

interface Props {
  classId: string;
  existing?: AutoMessageDto | null;
  onClose: () => void;
  onSave: (body: { channelId: string; cron: string; content: string; enabled: boolean }) => Promise<void>;
}

const DEFAULT_SCHEDULE: ScheduleValue = { freq: 'daily', days: [], hour: 9, minute: 0 };

export function AutoMessageEditor({ classId, existing, onClose, onSave }: Props) {
  const { toast } = useToast();
  const [channels, setChannels] = useState<ChannelDto[]>([]);
  const [channelId, setChannelId] = useState(existing?.channelId ?? '');
  const [schedule, setSchedule] = useState<ScheduleValue>(
    existing ? fromCron(existing.cron) ?? DEFAULT_SCHEDULE : DEFAULT_SCHEDULE,
  );
  const [enabled, setEnabled] = useState(existing?.enabled ?? true);
  const [saving, setSaving] = useState(false);
  const isNew = useRef(!existing);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      StarterKit,
      Placeholder.configure({ placeholder: '자동 발송할 메시지를 작성하세요…' }),
    ],
    content: existing?.content
      ? { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: existing.content }] }] }
      : { type: 'doc', content: [{ type: 'paragraph' }] },
    editorProps: {
      attributes: { class: 'daily-popup-editor focus:outline-none' },
    },
  });

  useEffect(() => {
    fetch(`/api/v1/classes/${classId}/channels`)
      .then((r) => r.ok ? r.json() : null)
      .then((j) => {
        const list = (j?.data ?? []).filter((ch: ChannelDto) => (ch.type === 'TEXT' || ch.type === 'ANNOUNCEMENT') && !ch.isPrivate);
        setChannels(list);
        if (isNew.current && list.length > 0) setChannelId((prev) => prev || list[0].id);
      })
      .catch(() => {});
  }, [classId]);

  const cron = useMemo(() => toCron(schedule), [schedule]);
  const previewLabel = useMemo(() => formatSchedule(schedule), [schedule]);

  async function handleSubmit() {
    if (!editor) return;
    if (!channelId) {
      toast('채널을 선택하세요', 'error');
      return;
    }
    if (schedule.freq === 'weekly' && schedule.days.length === 0) {
      toast('요일을 선택하세요', 'error');
      return;
    }
    const content = tiptapToMarkdown(editor.getJSON()).trim();
    if (!content) {
      toast('메시지 내용을 입력하세요', 'error');
      return;
    }
    if (content.length > 2000) {
      toast('메시지는 2000자 이하', 'error');
      return;
    }
    setSaving(true);
    try {
      await onSave({ channelId, cron, content, enabled });
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : '저장 실패', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 animate-fade-in" onClick={onClose}>
      <div className="flex h-[640px] max-h-[90vh] w-[680px] max-w-[95vw] flex-col overflow-hidden rounded-xl bg-[#313338] shadow-2xl" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation(); }}>
        <header className="flex items-center justify-between border-b border-[#202225] px-5 py-4">
          <h3 className="text-base font-semibold text-white">{existing ? '자동 메시지 편집' : '자동 메시지 추가'}</h3>
          <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-700 hover:text-white" aria-label="닫기">
            <X size={18} />
          </button>
        </header>

        <main className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <label className="flex items-center gap-2 text-sm text-zinc-300">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="h-4 w-4 rounded border-zinc-600 bg-[#2c2e35] text-orange-500 focus:ring-1 focus:ring-orange-500" />
            활성화
          </label>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">채널</label>
            <select
              value={channelId}
              onChange={(e) => setChannelId(e.target.value)}
              className="w-full rounded-lg bg-[#2c2e35] px-3 py-2 text-sm text-white focus:outline-none focus:ring-1 focus:ring-orange-500"
            >
              <option value="" disabled>채널을 선택하세요</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>{ch.type === 'ANNOUNCEMENT' ? '📢' : '#'} {ch.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">스케줄</label>
            <ScheduleInput value={schedule} onChange={setSchedule} />
            <p className="mt-2 text-xs text-zinc-500">→ {previewLabel} 발송</p>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-zinc-400">메시지</label>
            <Toolbar editor={editor} />
            <EditorContent editor={editor} />
          </div>
        </main>

        <footer className="flex justify-end gap-2 border-t border-[#202225] px-5 py-3">
          <button onClick={onClose} className="rounded-lg px-3 py-2 text-sm text-zinc-400 hover:text-white">취소</button>
          <button onClick={handleSubmit} disabled={saving} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:opacity-50">
            {saving ? '저장 중…' : '저장'}
          </button>
        </footer>
      </div>
    </div>
  );
}

function Toolbar({ editor }: { editor: Editor | null }) {
  if (!editor) return null;
  return (
    <div className="mb-2 flex flex-wrap gap-0.5 rounded-lg bg-[#2c2e35] p-1">
      <ToolbarBtn active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()} label="굵게"><Bold size={15} /></ToolbarBtn>
      <ToolbarBtn active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()} label="기울임"><Italic size={15} /></ToolbarBtn>
      <ToolbarBtn active={editor.isActive('heading', { level: 2 })} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} label="제목"><Heading2 size={15} /></ToolbarBtn>
      <span className="mx-1 h-5 w-px bg-zinc-700/60" />
      <ToolbarBtn active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()} label="목록"><List size={15} /></ToolbarBtn>
      <ToolbarBtn active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()} label="번호"><ListOrdered size={15} /></ToolbarBtn>
      <ToolbarBtn active={editor.isActive('blockquote')} onClick={() => editor.chain().focus().toggleBlockquote().run()} label="인용"><Quote size={15} /></ToolbarBtn>
    </div>
  );
}

function ToolbarBtn({ active, onClick, label, children }: { active: boolean; onClick: () => void; label: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${active ? 'bg-orange-500/20 text-orange-200' : 'text-zinc-400 hover:bg-zinc-700 hover:text-white'}`}
    >
      {children}
    </button>
  );
}
