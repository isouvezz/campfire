'use client';

/**
 * RichTextEditor — admin 페이지에서 markdown 본문을 작성할 때 쓰는 tiptap 기반 에디터.
 * 채팅(ChatInput)과 동일한 마크다운 직렬화 규칙을 따라 메시지가 채팅창과 동일하게 렌더된다.
 *
 * Props:
 *   - value: markdown string (controlled 형태로 부모가 보관)
 *   - onChange: markdown 변경 콜백
 *   - placeholder, disabled, minHeight 옵션
 */

import { useEffect, useRef } from 'react';
import { useEditor, EditorContent, type Editor, type JSONContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import { Bold, Italic, Strikethrough, Code, List, ListOrdered, Quote } from 'lucide-react';

interface RichTextEditorProps {
  value: string;
  onChange: (markdown: string) => void;
  placeholder?: string;
  disabled?: boolean;
  minHeight?: number;
  maxHeight?: number;
}

export function RichTextEditor({
  value,
  onChange,
  placeholder = '내용을 입력하세요...',
  disabled,
  minHeight = 120,
  maxHeight = 400,
}: RichTextEditorProps) {
  // value -> JSON state는 마운트 1회만 적용 (외부에서 reset 가능하도록 ref로 추적)
  const lastValueRef = useRef(value);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: { HTMLAttributes: { class: 'rounded bg-[#1e1f22] p-2 font-mono text-xs text-zinc-300 my-1 overflow-x-auto' } },
        code: { HTMLAttributes: { class: 'rounded bg-zinc-700/50 px-1 py-0.5 text-xs text-orange-300 font-mono' } },
        bulletList: { HTMLAttributes: { class: 'ml-4 list-disc' } },
        orderedList: { HTMLAttributes: { class: 'ml-4 list-decimal' } },
        blockquote: { HTMLAttributes: { class: 'border-l-2 border-zinc-600 pl-3 text-zinc-400' } },
        bold: { HTMLAttributes: { class: 'font-bold text-white' } },
        italic: { HTMLAttributes: { class: 'italic' } },
        strike: { HTMLAttributes: { class: 'line-through text-zinc-500' } },
      }),
      Placeholder.configure({
        placeholder,
        emptyEditorClass: 'is-editor-empty',
      }),
    ],
    editorProps: {
      attributes: {
        class: 'prose-sm max-w-none text-sm text-zinc-100 focus:outline-none px-3 py-2.5 overflow-y-auto',
        style: `min-height: ${minHeight}px; max-height: ${maxHeight}px;`,
      },
    },
    onUpdate: ({ editor: e }) => {
      onChange(editorToMarkdown(e));
    },
    editable: !disabled,
    immediatelyRender: false,
  });

  // 외부에서 value를 빈 문자열로 reset할 때 (전송 후 등) 에디터도 비우기
  useEffect(() => {
    if (!editor) return;
    if (value === lastValueRef.current) return;
    lastValueRef.current = value;
    if (value === '' && !editor.isEmpty) {
      editor.commands.clearContent();
    }
  }, [value, editor]);

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  return (
    <div className="overflow-hidden rounded-lg border border-zinc-700 bg-[#2c2e35]">
      <Toolbar editor={editor} disabled={disabled} />
      <EditorContent editor={editor} />
    </div>
  );
}

function Toolbar({ editor, disabled }: { editor: Editor | null; disabled?: boolean }) {
  if (!editor) return null;

  const btnBase =
    'flex h-7 w-7 items-center justify-center rounded text-zinc-400 transition-colors hover:bg-zinc-700/60 hover:text-zinc-100 disabled:opacity-40 disabled:hover:bg-transparent';
  const btnActive = 'bg-zinc-700/80 text-orange-300';

  function btn(active: boolean) {
    return active ? `${btnBase} ${btnActive}` : btnBase;
  }

  return (
    <div className="flex items-center gap-0.5 border-b border-zinc-700/60 bg-[#232428] px-2 py-1.5">
      <button
        type="button"
        disabled={disabled}
        onClick={() => editor.chain().focus().toggleBold().run()}
        className={btn(editor.isActive('bold'))}
        title="굵게 (Cmd/Ctrl+B)"
        aria-label="굵게"
      >
        <Bold size={14} />
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => editor.chain().focus().toggleItalic().run()}
        className={btn(editor.isActive('italic'))}
        title="기울임 (Cmd/Ctrl+I)"
        aria-label="기울임"
      >
        <Italic size={14} />
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => editor.chain().focus().toggleStrike().run()}
        className={btn(editor.isActive('strike'))}
        title="취소선"
        aria-label="취소선"
      >
        <Strikethrough size={14} />
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => editor.chain().focus().toggleCode().run()}
        className={btn(editor.isActive('code'))}
        title="코드"
        aria-label="코드"
      >
        <Code size={14} />
      </button>

      <div className="mx-1 h-4 w-px bg-zinc-700/60" />

      <button
        type="button"
        disabled={disabled}
        onClick={() => editor.chain().focus().toggleBulletList().run()}
        className={btn(editor.isActive('bulletList'))}
        title="목록"
        aria-label="목록"
      >
        <List size={14} />
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
        className={btn(editor.isActive('orderedList'))}
        title="번호 목록"
        aria-label="번호 목록"
      >
        <ListOrdered size={14} />
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => editor.chain().focus().toggleBlockquote().run()}
        className={btn(editor.isActive('blockquote'))}
        title="인용구"
        aria-label="인용구"
      >
        <Quote size={14} />
      </button>
    </div>
  );
}

/** TipTap JSON → 마크다운 (채팅의 ChatInput.tsx와 동일 규칙으로 직렬화) */
function editorToMarkdown(editor: Editor): string {
  return jsonToMarkdown(editor.getJSON());
}

function jsonToMarkdown(node: JSONContent): string {
  const children = node.content ?? [];
  switch (node.type) {
    case 'doc':
      return children.map(jsonToMarkdown).join('\n');
    case 'paragraph':
      return children.map(jsonToMarkdown).join('');
    case 'text': {
      let text = node.text ?? '';
      for (const mark of node.marks ?? []) {
        if (mark.type === 'bold') text = `**${text}**`;
        if (mark.type === 'italic') text = `*${text}*`;
        if (mark.type === 'code') text = `\`${text}\``;
        if (mark.type === 'strike') text = `~~${text}~~`;
      }
      return text;
    }
    case 'codeBlock':
      return '```\n' + children.map(jsonToMarkdown).join('') + '\n```';
    case 'bulletList':
      return children.map((item) => `- ${jsonToMarkdown(item)}`).join('\n');
    case 'orderedList':
      return children.map((item, i) => `${i + 1}. ${jsonToMarkdown(item)}`).join('\n');
    case 'listItem':
      return children.map(jsonToMarkdown).join('');
    case 'blockquote': {
      const inner = children.map(jsonToMarkdown).join('\n');
      return inner.split('\n').map((l) => `> ${l}`).join('\n');
    }
    case 'hardBreak':
      return '\n';
    default:
      return children.map(jsonToMarkdown).join('');
  }
}
