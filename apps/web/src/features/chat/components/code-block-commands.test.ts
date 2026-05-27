// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { createLowlight, common } from 'lowlight';
import { insertCodeBlockFromSelection, selectionTouchesCodeBlock, releaseCodeBlock } from './code-block-commands';

const lowlight = createLowlight(common);

function makeEditor(content = '<p>hello</p>') {
  return new Editor({
    extensions: [
      StarterKit.configure({ codeBlock: false }),
      CodeBlockLowlight.configure({ lowlight }),
    ],
    content,
  });
}

/** 전체 선택 후 반환 (selectAll) */
function selectAll(ed: Editor) {
  ed.commands.selectAll();
}

/** doc 첫 번째 codeBlock 노드의 text 반환. 없으면 null. */
function firstCodeBlockText(ed: Editor): string | null {
  let text: string | null = null;
  ed.state.doc.descendants((node) => {
    if (node.type.name === 'codeBlock' && text === null) {
      text = node.textContent;
    }
  });
  return text;
}

/** doc 최상위 자식 노드 타입 목록 반환 */
function topLevelNodeTypes(ed: Editor): string[] {
  const types: string[] = [];
  ed.state.doc.forEach((node) => types.push(node.type.name));
  return types;
}

/** doc 최상위 자식 노드들의 textContent 목록 반환 */
function topLevelTexts(ed: Editor): string[] {
  const texts: string[] = [];
  ed.state.doc.forEach((node) => texts.push(node.textContent));
  return texts;
}

/**
 * doc에서 첫 번째 codeBlock을 찾아 그 내부(텍스트 시작) 위치로 collapsed cursor를 이동
 * ProseMirror doc 구조: doc(pos=0) → codeBlock(pos=1) → text(pos=2)
 */
function setCursorInsideCodeBlock(ed: Editor) {
  let cbStartPos = -1;
  ed.state.doc.forEach((node, offset) => {
    if (node.type.name === 'codeBlock' && cbStartPos === -1) {
      // offset은 doc.forEach에서 offset-before-the-node 값
      // codeBlock 내부 텍스트 시작: offset + 1 (codeBlock 열기 토큰 건너뜀)
      cbStartPos = offset + 1;
    }
  });
  if (cbStartPos === -1) throw new Error('codeBlock not found in doc');
  const sel = TextSelection.create(ed.state.doc, cbStartPos);
  ed.view.dispatch(ed.state.tr.setSelection(sel));
}

let editor: Editor;

afterEach(() => {
  editor?.destroy();
});

// ---------------------------------------------------------------------------
// 1. insertCodeBlockFromSelection: 다중 단락 선택 → 단일 codeBlock
// ---------------------------------------------------------------------------
describe('insertCodeBlockFromSelection', () => {
  it('다중 단락 선택을 하나의 codeBlock으로 병합한다', () => {
    editor = makeEditor('<p>line one</p><p>line two</p><p>line three</p>');
    selectAll(editor);
    insertCodeBlockFromSelection(editor);

    const types = topLevelNodeTypes(editor);
    // ProseMirror 문서 불변성: doc는 항상 하나 이상의 블록 노드로 끝나야 함.
    // insertContentAt이 codeBlock을 삽입한 뒤 tiptap이 빈 단락을 후미에 추가함.
    expect(types[0]).toBe('codeBlock');

    const cbText = firstCodeBlockText(editor);
    // textBetween은 단락 경계에 '\n'을 삽입하므로 줄바꿈 포함 기대
    expect(cbText).toBe('line one\nline two\nline three');
  });

  it('단일 단락 선택도 codeBlock으로 변환한다', () => {
    editor = makeEditor('<p>hello world</p>');
    selectAll(editor);
    insertCodeBlockFromSelection(editor);

    expect(topLevelNodeTypes(editor)[0]).toBe('codeBlock');
    expect(firstCodeBlockText(editor)).toBe('hello world');
  });

  it('빈 단락 선택을 빈 codeBlock으로 변환한다', () => {
    editor = makeEditor('<p></p>');
    selectAll(editor);
    insertCodeBlockFromSelection(editor);

    expect(topLevelNodeTypes(editor)[0]).toBe('codeBlock');
    expect(firstCodeBlockText(editor)).toBe('');
  });
});

// ---------------------------------------------------------------------------
// 2. selectionTouchesCodeBlock: 드래그 선택 및 커서 위치에 따른 감지
// ---------------------------------------------------------------------------
describe('selectionTouchesCodeBlock', () => {
  it('일반 단락 전체 선택이면 false를 반환한다', () => {
    editor = makeEditor('<p>plain text</p>');
    selectAll(editor);
    expect(selectionTouchesCodeBlock(editor)).toBe(false);
  });

  it('codeBlock을 포함하는 selectAll 선택이면 true를 반환한다', () => {
    editor = makeEditor('<p>before</p>');
    selectAll(editor);
    insertCodeBlockFromSelection(editor);  // 전체를 codeBlock으로 변환
    selectAll(editor);                      // 다시 전체 선택
    expect(selectionTouchesCodeBlock(editor)).toBe(true);
  });

  it('codeBlock 내부 커서(collapsed selection)도 true를 반환한다 — nodesBetween이 조상 노드를 방문함', () => {
    // NOTE: ProseMirror의 nodesBetween(pos, pos) (collapsed)은 해당 위치의
    // 조상 노드(codeBlock 포함)를 방문하므로 collapsed cursor도 올바르게 감지됨.
    // 이는 bubble menu의 touchesCodeBlock 계산이 커서 위치에서도 정확히 동작함을 의미함.
    editor = makeEditor('<p>code here</p>');
    selectAll(editor);
    insertCodeBlockFromSelection(editor);

    setCursorInsideCodeBlock(editor);

    const result = selectionTouchesCodeBlock(editor);
    // ACTUAL BEHAVIOR: collapsed cursor inside codeBlock → true (ProseMirror nodesBetween visits ancestors)
    expect(result).toBe(true);
  });

  it('codeBlock에 걸친 드래그 선택이면 true를 반환한다', () => {
    editor = makeEditor('<p>before</p>');
    // 명시적으로 codeBlock 포함 JSON 구조 설정
    editor.commands.setContent({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'before' }] },
        { type: 'codeBlock', attrs: { language: null }, content: [{ type: 'text', text: 'code line' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'after' }] },
      ],
    });

    selectAll(editor);
    expect(selectionTouchesCodeBlock(editor)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 3. releaseCodeBlock: codeBlock → 줄 단위 단락 환원
// ---------------------------------------------------------------------------
describe('releaseCodeBlock', () => {
  it('단일 줄 codeBlock을 단락으로 환원하고 true를 반환한다', () => {
    editor = makeEditor('<p>single line</p>');
    selectAll(editor);
    insertCodeBlockFromSelection(editor);
    selectAll(editor);

    const result = releaseCodeBlock(editor);

    expect(result).toBe(true);
    // 환원 후 모든 최상위 노드가 paragraph 타입이어야 함
    const types = topLevelNodeTypes(editor);
    expect(types.every((t) => t === 'paragraph')).toBe(true);
    // "single line" 텍스트가 어느 단락에 존재해야 함
    expect(topLevelTexts(editor)).toContain('single line');
  });

  it('다중 줄 codeBlock을 줄 수만큼의 단락으로 환원한다', () => {
    editor = makeEditor('<p>line one</p><p>line two</p><p>line three</p>');
    selectAll(editor);
    insertCodeBlockFromSelection(editor);
    selectAll(editor);

    const result = releaseCodeBlock(editor);

    expect(result).toBe(true);
    const types = topLevelNodeTypes(editor);
    // 환원 후 모든 노드가 paragraph
    expect(types.every((t) => t === 'paragraph')).toBe(true);
    const texts = topLevelTexts(editor);
    // 원래 세 줄이 각각 단락으로 존재해야 함
    expect(texts).toContain('line one');
    expect(texts).toContain('line two');
    expect(texts).toContain('line three');
  });

  it('선택 범위에 codeBlock이 없으면 false를 반환한다', () => {
    editor = makeEditor('<p>just a paragraph</p>');
    selectAll(editor);

    const result = releaseCodeBlock(editor);

    expect(result).toBe(false);
    // 문서가 변경되지 않아야 함
    expect(topLevelNodeTypes(editor).every((t) => t === 'paragraph')).toBe(true);
  });

  it('빈 codeBlock을 빈 단락으로 환원한다', () => {
    editor = makeEditor('<p></p>');
    selectAll(editor);
    insertCodeBlockFromSelection(editor);  // 빈 codeBlock 생성
    selectAll(editor);

    const result = releaseCodeBlock(editor);

    expect(result).toBe(true);
    const types = topLevelNodeTypes(editor);
    expect(types.every((t) => t === 'paragraph')).toBe(true);
  });

  it('선택에 걸친 여러 codeBlock을 모두 환원한다 (다중 블록)', () => {
    editor = makeEditor('<pre><code>aaa</code></pre><p>mid</p><pre><code>bbb</code></pre>');
    selectAll(editor);

    const result = releaseCodeBlock(editor);

    expect(result).toBe(true);
    // 환원 후 codeBlock이 하나도 남지 않아야 함
    expect(topLevelNodeTypes(editor).some((t) => t === 'codeBlock')).toBe(false);
    const texts = topLevelTexts(editor);
    expect(texts).toContain('aaa');
    expect(texts).toContain('bbb');
  });
});

// ---------------------------------------------------------------------------
// 4. 라운드트립: insertCodeBlockFromSelection → releaseCodeBlock
// ---------------------------------------------------------------------------
describe('round-trip: insert → release', () => {
  it('단락들이 codeBlock이 됐다가 다시 단락으로 돌아온다', () => {
    editor = makeEditor('<p>alpha</p><p>beta</p><p>gamma</p>');

    // 전체 → codeBlock
    selectAll(editor);
    insertCodeBlockFromSelection(editor);

    // 첫 번째 노드가 codeBlock이고 내용이 줄바꿈으로 연결된 원문이어야 함
    expect(topLevelNodeTypes(editor)[0]).toBe('codeBlock');
    expect(firstCodeBlockText(editor)).toBe('alpha\nbeta\ngamma');

    // codeBlock → 단락들
    selectAll(editor);
    const released = releaseCodeBlock(editor);
    expect(released).toBe(true);

    // 텍스트 내용이 복원되고, 줄 수만큼 단락이 생성됨
    const types = topLevelNodeTypes(editor);
    expect(types.every((t) => t === 'paragraph')).toBe(true);
    const texts = topLevelTexts(editor);
    expect(texts).toContain('alpha');
    expect(texts).toContain('beta');
    expect(texts).toContain('gamma');
  });
});
