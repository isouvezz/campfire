// @vitest-environment jsdom
/**
 * 코드블록 헬퍼 추가 엣지케이스 테스트
 *
 * Harness pattern: makeEditor + ProseMirror TextSelection helpers
 * 기존 code-block-commands.test.ts와 동일한 셋업을 재사용.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/react';
import { TextSelection } from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { createLowlight, common } from 'lowlight';
import {
  insertCodeBlockFromSelection,
  selectionTouchesCodeBlock,
  releaseCodeBlock,
} from './code-block-commands';
import { jsonToMarkdown } from '@campfire/shared';

const lowlight = createLowlight(common);

// ---------------------------------------------------------------------------
// Editor factory (identical to code-block-commands.test.ts)
// ---------------------------------------------------------------------------
function makeEditor(content = '<p>hello</p>') {
  return new Editor({
    extensions: [
      StarterKit.configure({ codeBlock: false }),
      CodeBlockLowlight.configure({ lowlight }),
    ],
    content,
  });
}

/** 최상위 자식 노드 타입 목록 */
function topLevelNodeTypes(ed: Editor): string[] {
  const types: string[] = [];
  ed.state.doc.forEach((node) => types.push(node.type.name));
  return types;
}

/** 최상위 자식 노드 텍스트 목록 */
function topLevelTexts(ed: Editor): string[] {
  const texts: string[] = [];
  ed.state.doc.forEach((node) => texts.push(node.textContent));
  return texts;
}

/** doc에 codeBlock 노드가 존재하는지 */
function hasCodeBlock(ed: Editor): boolean {
  let found = false;
  ed.state.doc.descendants((node) => {
    if (node.type.name === 'codeBlock') found = true;
  });
  return found;
}

/** 첫 번째 codeBlock의 텍스트. 없으면 null. */
function firstCodeBlockText(ed: Editor): string | null {
  let text: string | null = null;
  ed.state.doc.descendants((node) => {
    if (node.type.name === 'codeBlock' && text === null) {
      text = node.textContent;
    }
  });
  return text;
}

/** doc에 있는 모든 텍스트 (nodeText를 flatten) */
function allText(ed: Editor): string {
  return ed.state.doc.textContent;
}

let editor: Editor;

afterEach(() => {
  editor?.destroy();
});

// ---------------------------------------------------------------------------
// 1. Mixed selection: codeBlock + adjacent paragraph → release + detection
// ---------------------------------------------------------------------------
describe('mixed selection: codeBlock + adjacent paragraph', () => {
  it('selectionTouchesCodeBlock은 선택이 codeBlock에 걸치면 true를 반환한다', () => {
    editor = makeEditor('<p>before</p>');
    editor.commands.setContent({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'before' }] },
        { type: 'codeBlock', attrs: { language: null }, content: [{ type: 'text', text: 'code' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'after' }] },
      ],
    });

    // codeBlock과 뒤 단락(after)을 포괄하는 선택:
    // para1 끝(before para close) ~ after para 내부
    const doc = editor.state.doc;
    // para1 = pos 0..8 (open=1, 'before'=6, close=1 → size 8)
    // codeBlock = pos 8..15 (open=1, 'code'=4, close=1 → size 6... wait let me compute)
    // Actually: doc open=0, para1[open=1,'before'(6chars),close=1]=8 → para1 ends at 8
    // codeBlock[open=1,'code'(4chars),close=1]=6 → at pos 8, ends at 14
    // para2[open=1,'after'(5chars),close=1]=7 → at pos 14, ends at 21
    // So codeBlock is at offset 8 in the doc → positions 8..14
    // Let's select from inside para1 (pos 3) to inside para2 (pos 16)
    const from = 3; // inside 'before'
    const to = doc.content.size - 2; // somewhere inside 'after'
    const sel = TextSelection.create(doc, from, to);
    editor.view.dispatch(editor.state.tr.setSelection(sel));

    expect(selectionTouchesCodeBlock(editor)).toBe(true);
  });

  it('releaseCodeBlock은 혼합 선택에서 codeBlock을 단락으로 환원한다', () => {
    editor = makeEditor('<p>before</p>');
    editor.commands.setContent({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'before' }] },
        { type: 'codeBlock', attrs: { language: null }, content: [{ type: 'text', text: 'code' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'after' }] },
      ],
    });

    editor.commands.selectAll();
    const result = releaseCodeBlock(editor);

    expect(result).toBe(true);
    expect(hasCodeBlock(editor)).toBe(false);
    expect(topLevelTexts(editor)).toContain('code');
  });
});

// ---------------------------------------------------------------------------
// 2. Text before and after a code block: full selectAll + release
// ---------------------------------------------------------------------------
describe('before/codeBlock/after 구조 전체 선택 후 release', () => {
  it('codeBlock이 없어지고 before/code/after 텍스트가 모두 보존된다', () => {
    editor = makeEditor('<p>before</p>');
    editor.commands.setContent({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'before' }] },
        { type: 'codeBlock', attrs: { language: null }, content: [{ type: 'text', text: 'code' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'after' }] },
      ],
    });

    editor.commands.selectAll();
    const result = releaseCodeBlock(editor);

    expect(result).toBe(true);

    // codeBlock이 하나도 남아서는 안 된다
    expect(hasCodeBlock(editor)).toBe(false);

    const types = topLevelNodeTypes(editor);
    // 모든 최상위 노드가 paragraph여야 한다
    expect(types.every((t) => t === 'paragraph')).toBe(true);

    const texts = topLevelTexts(editor);
    expect(texts).toContain('before');
    expect(texts).toContain('code');
    expect(texts).toContain('after');
  });
});

// ---------------------------------------------------------------------------
// 3. insertCodeBlockFromSelection on a partial selection
// ---------------------------------------------------------------------------
describe('insertCodeBlockFromSelection: 부분 선택', () => {
  it('단락의 일부만 선택했을 때 해당 텍스트가 codeBlock이 되고 나머지 텍스트는 보존된다', () => {
    // doc: <p>hello world</p>
    // ProseMirror 위치 계산:
    //   position 0 = doc 열기 전
    //   position 1 = paragraph 내부 첫 문자 앞 ('h' 바로 앞)
    //   'h'=1, 'e'=2, 'l'=3, 'l'=4, 'o'=5, ' '=6, 'w'=7, 'o'=8, 'r'=9, 'l'=10, 'd'=11
    //   'hello' 선택: from=1, to=6 (to는 exclusive → positions 1..5 = 'hello')
    editor = makeEditor('<p>hello world</p>');

    const doc = editor.state.doc;
    // from=1: 'h' 앞, to=6: 'hello' 뒤(space 앞)
    const sel = TextSelection.create(doc, 1, 6);
    editor.view.dispatch(editor.state.tr.setSelection(sel));

    // 선택 텍스트 확인
    const selText = doc.textBetween(1, 6, '\n');
    expect(selText).toBe('hello');

    insertCodeBlockFromSelection(editor);

    // 'hello' → codeBlock으로 변환됨
    const codeText = firstCodeBlockText(editor);
    expect(codeText).toBe('hello');

    // 나머지 텍스트 ' world'(또는 'world')가 문서에 남아 있어야 함
    const fullText = allText(editor);
    expect(fullText).toContain('world');

    // codeBlock이 존재해야 함
    expect(hasCodeBlock(editor)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 4. Round-trip with language attribute → jsonToMarkdown
// ---------------------------------------------------------------------------
describe('language 속성 라운드트립: codeBlock → JSON → markdown', () => {
  it('language 속성이 JSON에 반영되고 jsonToMarkdown이 ```javascript 펜스를 생성한다', () => {
    editor = makeEditor('<p>const x = 1</p>');
    editor.commands.selectAll();
    insertCodeBlockFromSelection(editor);

    // codeBlock 내부에 커서를 위치시킨다
    // doc: codeBlock(pos=0..N), paragraph(trailing)
    // codeBlock open token at offset 0 in doc → internal pos = 1
    let cbPos = -1;
    editor.state.doc.forEach((node, offset) => {
      if (node.type.name === 'codeBlock' && cbPos === -1) {
        cbPos = offset + 1;
      }
    });
    expect(cbPos).toBeGreaterThan(0);

    const innerSel = TextSelection.create(editor.state.doc, cbPos);
    editor.view.dispatch(editor.state.tr.setSelection(innerSel));

    // language 속성 설정
    editor.commands.updateAttributes('codeBlock', { language: 'javascript' });

    // JSON 검증
    const json = editor.getJSON();
    const codeBlockNode = json.content?.find((n) => n.type === 'codeBlock');
    expect(codeBlockNode).toBeDefined();
    expect(codeBlockNode?.attrs?.['language']).toBe('javascript');

    // markdown 직렬화 검증
    const md = jsonToMarkdown(json);
    expect(md).toContain('```javascript');
    expect(md).toContain('const x = 1');
    expect(md).toContain('```');
  });

  it('language가 null이면 jsonToMarkdown이 언어 없는 ```  펜스를 생성한다', () => {
    editor = makeEditor('<p>plain code</p>');
    editor.commands.selectAll();
    insertCodeBlockFromSelection(editor);

    const json = editor.getJSON();
    const codeBlockNode = json.content?.find((n) => n.type === 'codeBlock');
    // language attr는 null 또는 undefined
    const lang = codeBlockNode?.attrs?.['language'];
    expect(lang == null || lang === '' || lang === 'null').toBe(true);

    const md = jsonToMarkdown(json);
    // 언어 없는 펜스: ``` 바로 뒤에 줄바꿈 (언어명 없음)
    expect(md).toMatch(/^```\n/m);
    expect(md).toContain('plain code');
  });
});

// ---------------------------------------------------------------------------
// 5. releaseCodeBlock 두 번 호출 (idempotent-ish)
// ---------------------------------------------------------------------------
describe('releaseCodeBlock 두 번 호출: 두 번째는 false', () => {
  it('첫 번째 release는 true, 두 번째는 false를 반환한다', () => {
    editor = makeEditor('<p>some code</p>');
    editor.commands.selectAll();
    insertCodeBlockFromSelection(editor);

    editor.commands.selectAll();
    const first = releaseCodeBlock(editor);
    expect(first).toBe(true);
    expect(hasCodeBlock(editor)).toBe(false);

    // 두 번째: codeBlock 없으니 false
    editor.commands.selectAll();
    const second = releaseCodeBlock(editor);
    expect(second).toBe(false);

    // 문서 변경 없음 — 여전히 paragraph만 존재
    expect(topLevelNodeTypes(editor).every((t) => t === 'paragraph')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 6. Code block with blank lines
// ---------------------------------------------------------------------------
describe('빈 줄 포함 codeBlock: insert → release', () => {
  it('빈 줄이 포함된 코드블록이 환원되면 빈 단락과 텍스트 단락으로 분리된다', () => {
    // 'a\n\nb' : 3줄 (a, 빈 줄, b)
    editor = makeEditor('<p>seed</p>');
    editor.commands.setContent({
      type: 'doc',
      content: [
        {
          type: 'codeBlock',
          attrs: { language: null },
          content: [{ type: 'text', text: 'a\n\nb' }],
        },
      ],
    });

    // codeBlock이 존재하고 텍스트가 'a\n\nb'인지 확인
    expect(firstCodeBlockText(editor)).toBe('a\n\nb');

    editor.commands.selectAll();
    const result = releaseCodeBlock(editor);
    expect(result).toBe(true);
    expect(hasCodeBlock(editor)).toBe(false);

    const texts = topLevelTexts(editor);
    // 'a' 단락과 'b' 단락이 있어야 함
    expect(texts).toContain('a');
    expect(texts).toContain('b');

    // 빈 줄('') → 빈 단락이 존재해야 함
    // releaseCodeBlock은 split('\n')으로 각 줄을 paragraph로 → ['a', '', 'b'] → 3 paragraphs
    expect(texts).toContain('');

    const types = topLevelNodeTypes(editor);
    expect(types.every((t) => t === 'paragraph')).toBe(true);
    // 3개의 paragraph (a, 빈줄, b)
    expect(types.length).toBeGreaterThanOrEqual(3);
  });
});

// ---------------------------------------------------------------------------
// 7. insertCodeBlockFromSelection with collapsed cursor (no selection)
// ---------------------------------------------------------------------------
describe('insertCodeBlockFromSelection: collapsed cursor (선택 없음)', () => {
  /**
   * 가드 적용 후 동작: 선택이 없으면(from === to) no-op — 의도치 않은 빈 코드블록을
   * 삽입하지 않는다. (버블 메뉴는 선택 있을 때만 떠서 UI상 도달 불가하나 헬퍼 자체를 견고하게.)
   */
  it('collapsed cursor(단락 중간) → no-op, 코드블록 미삽입', () => {
    editor = makeEditor('<p>hello world</p>');
    const sel = TextSelection.create(editor.state.doc, 4, 4);
    editor.view.dispatch(editor.state.tr.setSelection(sel));
    expect(editor.state.selection.from).toBe(editor.state.selection.to);

    insertCodeBlockFromSelection(editor);

    expect(hasCodeBlock(editor)).toBe(false);     // 빈 코드블록 안 생김
    expect(allText(editor)).toContain('hello');   // 원문 보존
  });

  it('collapsed cursor(단락 시작) → no-op', () => {
    editor = makeEditor('<p>test paragraph</p>');
    const sel = TextSelection.create(editor.state.doc, 1, 1);
    editor.view.dispatch(editor.state.tr.setSelection(sel));

    insertCodeBlockFromSelection(editor);

    expect(hasCodeBlock(editor)).toBe(false);
  });
});
