'use client';

import { NodeViewWrapper, NodeViewContent, type ReactNodeViewProps } from '@tiptap/react';

const LANGUAGES = ['plaintext', 'javascript', 'typescript', 'python', 'json', 'bash', 'html', 'css', 'sql', 'java', 'go', 'rust', 'c', 'cpp', 'markdown', 'yaml'];

export function CodeBlockView({ node, updateAttributes }: ReactNodeViewProps) {
  const language = (node.attrs['language'] as string | null) || 'plaintext';
  // 목록 밖 언어(예: lowlight 자동감지 kotlin/php)도 옵션으로 노출해 값이 plaintext로 묻히지 않게.
  const options = LANGUAGES.includes(language) ? LANGUAGES : [language, ...LANGUAGES];
  return (
    <NodeViewWrapper className="relative my-1">
      <select
        contentEditable={false}
        value={language}
        onChange={(e) => updateAttributes({ language: e.target.value })}
        className="absolute right-1 top-1 z-10 rounded bg-control px-1 py-0.5 text-[10px] text-hover-foreground focus:outline-none"
      >
        {options.map((l) => <option key={l} value={l}>{l}</option>)}
      </select>
      <pre className="overflow-x-auto rounded bg-code-bg p-2 font-mono text-xs text-hover-foreground">
        <NodeViewContent<'code'> as="code" />
      </pre>
    </NodeViewWrapper>
  );
}
