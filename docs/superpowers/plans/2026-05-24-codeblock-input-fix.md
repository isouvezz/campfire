# 코드블록 입력 수정 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 여러 줄 코드 공유가 슬랙처럼 동작하도록: 코드 추정 붙여넣기→단일 코드블록, 선택→단일 블록 병합, 인라인 코드 파편화 차단, 버블 메뉴 위치 수정.

**Architecture:** ProseMirror `handlePaste` 텍스트 분기 + 버블 메뉴 onClick에서 선택 텍스트를 `\n`으로 합쳐 단일 `codeBlock` 삽입. 코드 추정은 순수 함수 휴리스틱. 마이그레이션 없음.

**Tech Stack:** TypeScript strict, React, tiptap v3 (ProseMirror), vitest.

**Spec:** `docs/superpowers/specs/2026-05-24-codeblock-input-fix-design.md`

---

## Task 1: 여러 줄 코드블록 직렬화 round-trip 테스트 (회귀 가드)

**Files:**
- Modify: `packages/shared/src/__tests__/tiptap-to-markdown.test.ts`

단일 코드블록에 줄바꿈 텍스트가 들어가면 ` ```\n...multiline...\n``` `로 직렬화되는지 잠금(직렬화기는 이미 text 노드의 `\n`을 보존 → 통과해야 함).

- [ ] **Step 1: 테스트 추가**

`tiptap-to-markdown.test.ts`에 추가:
```ts
  it('여러 줄 코드블록 → 단일 fence + 줄바꿈 보존', () => {
    const json = {
      type: 'doc',
      content: [
        { type: 'codeBlock', attrs: { language: 'javascript' }, content: [{ type: 'text', text: 'const a = 1;\nconst b = 2;\nreturn a + b;' }] },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('```javascript\nconst a = 1;\nconst b = 2;\nreturn a + b;\n```');
  });
```

- [ ] **Step 2: 실행(통과 기대 — 가드)**

Run: `pnpm --filter @campfire/shared test tiptap-to-markdown`
Expected: PASS(전체). 만약 실패하면 직렬화기 codeBlock case를 점검(텍스트 `\n` 보존).

- [ ] **Step 3: 커밋**

```bash
git add packages/shared/src/__tests__/tiptap-to-markdown.test.ts
git commit -m "test(chat): 여러 줄 코드블록 직렬화 round-trip 가드"
```

---

## Task 2: 코드 추정 휴리스틱 (`isLikelyCode`)

**Files:**
- Modify: `apps/web/src/features/chat/components/_lib.ts`
- Modify: `apps/web/src/features/chat/components/_lib.test.ts`

붙여넣은 텍스트가 코드일 가능성 판정(보수적 — 일반 다단락 오인 방지).

- [ ] **Step 1: 실패 테스트 추가**

`_lib.test.ts`에 추가:
```ts
import { isLikelyCode } from './_lib';

describe('isLikelyCode', () => {
  it('들여쓰기 있는 여러 줄 → 코드', () => {
    expect(isLikelyCode('function f() {\n  return 1;\n}')).toBe(true);
  });
  it('코드 토큰 있는 여러 줄 → 코드', () => {
    expect(isLikelyCode('const a = 1;\nconst b = 2;')).toBe(true);
  });
  it('일반 다단락 산문 → 코드 아님', () => {
    expect(isLikelyCode('안녕하세요 여러분\n오늘 공지드립니다\n참고 바랍니다')).toBe(false);
  });
  it('한 줄 → 코드 아님(여러 줄만 대상)', () => {
    expect(isLikelyCode('const a = 1;')).toBe(false);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test "_lib"`
Expected: FAIL — isLikelyCode 미존재.

- [ ] **Step 3: 구현**

`_lib.ts`에 추가:
```ts
/**
 * 붙여넣은 텍스트가 코드 블록일 가능성(보수적). 여러 줄 + (들여쓰기 줄 존재 또는 코드 토큰).
 * 일반 다단락 산문을 코드블록으로 오인하지 않도록 신호가 있을 때만 true.
 */
export function isLikelyCode(text: string): boolean {
  if (!text.includes('\n')) return false;
  const hasIndent = /^[ \t]{2,}/m.test(text) || /\t/.test(text);
  const hasCodeToken = /[{};]|=>|\b(function|const|let|var|import|export|class|def|return|public|private|interface|async|await)\b/.test(text);
  return hasIndent || hasCodeToken;
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test "_lib"` → PASS. typecheck 성공.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/chat/components/_lib.ts apps/web/src/features/chat/components/_lib.test.ts
git commit -m "feat(chat): 코드 추정 휴리스틱 isLikelyCode 추가"
```

---

## Task 3: 스마트 붙여넣기 (handlePaste 텍스트 분기)

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatInput.tsx`

코드 추정 여러 줄 텍스트 붙여넣기 → 단일 코드블록 삽입(줄바꿈 내부 보존).

- [ ] **Step 1: import + handlePaste 확장**

`ChatInput.tsx`에 `isLikelyCode` import 추가(`./_lib`에서). 기존 `handlePaste`(파일 분기, ~248-261)에서 **`if (pasted.length === 0) return false;` 줄을 다음으로 교체**(파일이 없을 때 코드 텍스트 분기를 타도록 — 기존 early return을 대체):
```ts
        if (pasted.length === 0) {
          // 코드 추정 여러 줄 텍스트 → 단일 코드블록(줄바꿈 보존). 그 외는 기본 동작.
          const text = (event as ClipboardEvent).clipboardData?.getData('text/plain') ?? '';
          if (isLikelyCode(text)) {
            const { state, dispatch } = _view;
            const cb = state.schema.nodes['codeBlock'];
            if (cb) {
              dispatch(state.tr.replaceSelectionWith(cb.create(null, text ? state.schema.text(text) : undefined)));
              return true;
            }
          }
          return false;
        }
```
(`handlePaste: (_view, event) =>` 시그니처의 `_view` 사용. file이 있으면 기존 흐름대로 `processFilesRef.current(pasted); return true;`가 실행되고, file이 없을 때만 위 코드 텍스트 분기를 탄다. 단일 `replaceSelectionWith`이므로 ProseMirror 기본 단락 분리가 차단됨.)

- [ ] **Step 2: 검증**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: clean. (런타임은 Task 5.)

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/chat/components/ChatInput.tsx
git commit -m "feat(chat): 코드 붙여넣기 시 단일 코드블록으로 삽입 (스마트 페이스트)"
```

---

## Task 4: 버블 메뉴 — 단일 블록 병합 + 인라인 분기 + 위치

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatInput.tsx`

선택을 단일 코드블록으로 병합, 여러 줄 선택 시 인라인 코드 대신 코드블록, 버블 위치 보정.

- [ ] **Step 1: 선택→단일 코드블록 헬퍼**

`ChatInput.tsx` 컴포넌트 내부(또는 파일 스코프 함수)에 추가:
```ts
  function insertCodeBlockFromSelection(ed: Editor) {
    const { from, to } = ed.state.selection;
    const text = ed.state.doc.textBetween(from, to, '\n'); // 블록 경계를 \n으로 합침
    ed.chain().focus().insertContentAt({ from, to }, { type: 'codeBlock', content: text ? [{ type: 'text', text }] : [] }).run();
  }
```
(`Editor` 타입은 이미 import됨: `import { ..., type Editor } from '@tiptap/react'`.)

- [ ] **Step 2: 버블 버튼 onClick 수정**

버블 메뉴(라인 ~535-561)에서:
- `<>`(인라인 코드) 버튼 onClick을 — 여러 블록 선택이면 코드블록 병합, 아니면 인라인 토글:
```tsx
              onMouseDown={(e) => {
                e.preventDefault();
                const { from, to } = editor.state.selection;
                const multi = editor.state.doc.textBetween(from, to, '\n').includes('\n');
                if (multi) insertCodeBlockFromSelection(editor);
                else editor.chain().focus().toggleCode().run();
              }}
```
- `{ }`(코드블록) 버튼 onClick을 `insertCodeBlockFromSelection(editor)`로 교체(단일/여러 블록 모두 하나의 블록):
```tsx
              onMouseDown={(e) => { e.preventDefault(); insertCodeBlockFromSelection(editor); }}
```

- [ ] **Step 3: 버블 위치(placement)**

`<BubbleMenu editor={editor} updateDelay={0} ...>`에 floating-ui placement 추가:
```tsx
          <BubbleMenu editor={editor} updateDelay={0} options={{ placement: 'top-start' }} className="...">
```
(설치된 `@tiptap/react/menus` BubbleMenu의 `options` prop은 floating-ui props. placement만 지정, 나머지 기본. 타입 확인 후 적용.)

- [ ] **Step 4: 검증**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: clean.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/chat/components/ChatInput.tsx
git commit -m "feat(chat): 버블 코드블록 단일 병합·여러 줄 인라인 분기·위치(placement) 수정"
```

---

## Task 5: 검증 + 런타임 QA

**Files:** (없음)

- [ ] **Step 1: 전체 verify**

Run: `pnpm verify`
Expected: 신규/기존 단위 테스트 통과(사전 환경 의존 `admin.test.ts` 등 전체 병렬 flaky는 무관 — 개별 실행으로 확인).

- [ ] **Step 2: dev 런타임 (chrome-devtools)**

1. **스마트 붙여넣기**: 여러 줄 코드(들여쓰기/토큰 포함)를 컴포저에 붙여넣기 → **단일 코드블록**(파편화 X) + 언어 드롭다운. 일반 다단락 산문 붙여넣기 → 일반 단락(코드블록 아님).
2. **선택 병합**: 여러 줄 입력 후 전체 선택 → `{ }` → **하나의 코드블록**.
3. **인라인 분기**: 한 단어 선택 → `<>` → 인라인 코드. 여러 줄 선택 → `<>` → 코드블록(인라인 파편화 없음).
4. **버블 위치**: 선택 시 버블이 **선택 영역 바로 위**(0,0 아님).
5. **전송→렌더**: 단일 코드블록이 받는 화면에서 단일 하이라이트 블록 + 복사 버튼.

- [ ] **Step 3: 결과 보고** — UI 확인 불가 항목 명시.

---

## Self-Review (작성자 체크 완료)

**Spec coverage:** D1(스마트 붙여넣기)→Task 2(휴리스틱)+Task 3(handlePaste); D2(선택 단일 병합)→Task 4 Step 1-2; D3(인라인 분기)→Task 4 Step 2; D4(버블 위치)→Task 4 Step 3. 직렬화 round-trip 가드→Task 1. 마이그레이션 없음 ✅.

**Type consistency:** `isLikelyCode(text: string): boolean` Task 2 정의→Task 3 사용. `insertCodeBlockFromSelection(ed: Editor)` Task 4 정의→`<>`/`{ }` onClick 사용. codeBlock 노드/`textBetween(...,'\n')`/`insertContentAt` 일관.

**Placeholder scan:** Task 3의 `_view` 파라미터명·Task 4의 BubbleMenu `options` 타입 확인 지시는 실제 설치 코드 확인 지점 — placeholder 아님.
