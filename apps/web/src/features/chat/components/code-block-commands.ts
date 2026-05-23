import type { Editor } from '@tiptap/react';
import type { Node } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';

/** 선택 범위를 단일 코드블록으로 병합. 선택이 없으면(붕괴 커서) 빈 코드블록을 만들지 않고 no-op. */
export function insertCodeBlockFromSelection(ed: Editor) {
  const { from, to } = ed.state.selection;
  if (from === to) return; // 선택 없음 → 의도치 않은 빈 코드블록 삽입 방지
  const text = ed.state.doc.textBetween(from, to, '\n');
  ed.chain().focus().insertContentAt({ from, to }, { type: 'codeBlock', content: text ? [{ type: 'text', text }] : [] }).run();
}

/** 현재 선택이 코드블록 노드에 걸치는지 (cursor·드래그·trailing 단락 포함 케이스 모두 견고) */
export function selectionTouchesCodeBlock(ed: Editor): boolean {
  const { from, to } = ed.state.selection;
  let touches = false;
  ed.state.doc.nodesBetween(from, to, (node) => { if (node.type.name === 'codeBlock') touches = true; });
  return touches;
}

/**
 * 선택에 걸친 모든 코드블록을 줄 단위 단락으로 환원(코드블록 해제). 해제 성공 시 true.
 * 여러 블록을 뒤→앞 순서로 교체해 앞쪽 위치가 유효하게 유지되도록 한다.
 */
export function releaseCodeBlock(ed: Editor): boolean {
  const { state } = ed.view;
  const { from, to } = state.selection;
  const blocks: { pos: number; node: Node }[] = [];
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === 'codeBlock') blocks.push({ pos, node });
  });
  if (blocks.length === 0) return false;
  let tr = state.tr;
  // 뒤에서 앞으로 — 이전 교체가 앞쪽 블록 위치를 흔들지 않음
  for (let i = blocks.length - 1; i >= 0; i--) {
    const { pos, node } = blocks[i]!;
    const lines = node.textContent.split('\n');
    const paragraphs = lines.map((line) =>
      state.schema.nodes['paragraph']!.create(null, line ? state.schema.text(line) : undefined),
    );
    tr = tr.replaceWith(pos, pos + node.nodeSize, paragraphs);
  }
  // 커서를 첫 환원 블록 시작 부근으로 (가장 앞 위치라 교체 영향 없음)
  const cursorPos = Math.min(blocks[0]!.pos + 1, tr.doc.content.size);
  tr = tr.setSelection(TextSelection.create(tr.doc, cursorPos));
  ed.view.dispatch(tr);
  ed.view.focus();
  return true;
}
