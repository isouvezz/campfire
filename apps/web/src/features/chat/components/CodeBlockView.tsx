'use client';

import { NodeViewWrapper, NodeViewContent, type ReactNodeViewProps } from '@tiptap/react';

const LANGUAGES = ['plaintext', 'javascript', 'typescript', 'python', 'json', 'bash', 'html', 'css', 'sql', 'java', 'go', 'rust', 'c', 'cpp', 'markdown', 'yaml'];

export function CodeBlockView({ node, updateAttributes }: ReactNodeViewProps) {
  const language = (node.attrs['language'] as string | null) || 'plaintext';
  return (
    <NodeViewWrapper className="relative my-1">
      <select
        contentEditable={false}
        value={LANGUAGES.includes(language) ? language : 'plaintext'}
        onChange={(e) => updateAttributes({ language: e.target.value })}
        className="absolute right-1 top-1 z-10 rounded bg-zinc-700 px-1 py-0.5 text-[10px] text-zinc-300 focus:outline-none"
      >
        {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
      </select>
      <pre className="overflow-x-auto rounded bg-[#1e1f22] p-2 font-mono text-xs text-zinc-300">
        <NodeViewContent<'code'> as="code" />
      </pre>
    </NodeViewWrapper>
  );
}
