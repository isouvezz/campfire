# 코드블록 고도화 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 채팅 코드블록을 작성 중 문법 하이라이트(lowlight) + 언어 드롭다운 + 언어 마크다운 round-trip으로 고도화.

**Architecture:** 컴포저 StarterKit 기본 codeBlock을 `CodeBlockLowlight`(이미 설치, lowlight)로 교체하고 React NodeView로 언어 드롭다운을 붙인다. 직렬화기가 언어를 ` ```lang ` 으로 출력해 받는 쪽(rehype-highlight)이 언어별 하이라이트. DB 마이그레이션 없음.

**Tech Stack:** TypeScript strict, React, tiptap v3 (@tiptap/extension-code-block-lowlight, lowlight, @tiptap/react NodeView), vitest.

**Spec:** `docs/superpowers/specs/2026-05-23-codeblock-enhancement-design.md`

---

## Task 1: 직렬화기 언어 round-trip (shared)

**Files:**
- Modify: `packages/shared/src/markdown/tiptap-to-markdown.ts` (codeBlock case)
- Modify: `packages/shared/src/__tests__/tiptap-to-markdown.test.ts`

- [ ] **Step 1: 실패 테스트 추가**

`tiptap-to-markdown.test.ts`에 추가(기존 describe 내):
```ts
  it('codeBlock language → ```lang fence', () => {
    const json = {
      type: 'doc',
      content: [
        { type: 'codeBlock', attrs: { language: 'typescript' }, content: [{ type: 'text', text: 'const a = 1;' }] },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('```typescript\nconst a = 1;\n```');
  });

  it('codeBlock without language(또는 plaintext) → 언어 없는 ``` fence', () => {
    const json = {
      type: 'doc',
      content: [
        { type: 'codeBlock', attrs: { language: 'plaintext' }, content: [{ type: 'text', text: 'plain' }] },
      ],
    };
    expect(jsonToMarkdown(json)).toBe('```\nplain\n```');
  });
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/shared test tiptap-to-markdown`
Expected: FAIL — 현재 codeBlock case가 언어 미반영.

- [ ] **Step 3: codeBlock case 수정**

`tiptap-to-markdown.ts`의 `case 'codeBlock':`(현재 `return '```\n' + ... + '\n```';`)를 다음으로 교체:
```ts
    case 'codeBlock': {
      const lang = (node.attrs?.['language'] as string | undefined) ?? '';
      const fenceLang = lang && lang !== 'plaintext' ? lang : '';
      return '```' + fenceLang + '\n' + children.map(jsonToMarkdown).join('') + '\n```';
    }
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/shared test tiptap-to-markdown`
Expected: PASS (전체). typecheck 성공.

- [ ] **Step 5: 커밋**

```bash
git add packages/shared/src/markdown/tiptap-to-markdown.ts packages/shared/src/__tests__/tiptap-to-markdown.test.ts
git commit -m "feat(chat): 코드블록 직렬화에 언어 fence(```lang) 반영"
```

---

## Task 2: 컴포저 CodeBlockLowlight 연결

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatInput.tsx`

타이핑 중 문법 하이라이트. StarterKit 기본 codeBlock 비활성 + CodeBlockLowlight 추가.

- [ ] **Step 1: import 추가**

`ChatInput.tsx` 상단 import:
```ts
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { createLowlight, common } from 'lowlight';
```
파일 상단(컴포넌트 밖) 모듈 스코프에 lowlight 인스턴스 1회 생성:
```ts
const lowlight = createLowlight(common);
```

- [ ] **Step 2: StarterKit codeBlock 비활성 + CodeBlockLowlight 추가**

`StarterKit.configure({...})`(line 93-103)에서 `codeBlock: { HTMLAttributes: {...} }`(line 95) 줄을 `codeBlock: false,`로 변경.
extensions 배열에서 StarterKit 다음(예: `Link.configure(...)` 근처)에 추가:
```ts
      CodeBlockLowlight.configure({
        lowlight,
        defaultLanguage: 'plaintext',
        HTMLAttributes: { class: 'rounded bg-[#1e1f22] p-2 font-mono text-xs text-zinc-300 my-1 overflow-x-auto max-w-full' },
      }),
```

- [ ] **Step 3: 검증**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: clean. (런타임 하이라이트는 Task 5에서 확인.)

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/chat/components/ChatInput.tsx
git commit -m "feat(chat): 컴포저 코드블록 lowlight 문법 하이라이트 연결"
```

---

## Task 3: 언어 드롭다운 NodeView

**Files:**
- Create: `apps/web/src/features/chat/components/CodeBlockView.tsx`
- Modify: `apps/web/src/features/chat/components/ChatInput.tsx`

코드블록에 우상단 언어 select. 변경 시 `language` attr 갱신 → lowlight 재하이라이트 + 직렬화에 반영.

- [ ] **Step 1: CodeBlockView 컴포넌트 생성**

`apps/web/src/features/chat/components/CodeBlockView.tsx`:
```tsx
'use client';

import { NodeViewWrapper, NodeViewContent, type ReactNodeViewProps } from '@tiptap/react';

const LANGUAGES = ['plaintext', 'javascript', 'typescript', 'python', 'json', 'bash', 'html', 'css', 'sql', 'java', 'go', 'rust', 'c', 'cpp', 'markdown', 'yaml'];

export function CodeBlockView({ node, updateAttributes }: ReactNodeViewProps) {
  const language = (node.attrs.language as string | null) || 'plaintext';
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
        <NodeViewContent as="code" />
      </pre>
    </NodeViewWrapper>
  );
}
```
> `ReactNodeViewProps`의 정확한 필드(`node`, `updateAttributes`)는 `@tiptap/react` 설치 타입으로 확인. 타입명이 다르면(`NodeViewProps` 등) 설치된 export에 맞춰 조정.

- [ ] **Step 2: CodeBlockLowlight에 NodeView 연결**

`ChatInput.tsx`에서 Task 2의 `CodeBlockLowlight.configure({...})`를 `.extend({ addNodeView })`와 결합:
```ts
import { ReactNodeViewRenderer } from '@tiptap/react';
import { CodeBlockView } from './CodeBlockView';
```
extensions의 CodeBlockLowlight를:
```ts
      CodeBlockLowlight.extend({
        addNodeView() { return ReactNodeViewRenderer(CodeBlockView); },
      }).configure({
        lowlight,
        defaultLanguage: 'plaintext',
        HTMLAttributes: { class: 'rounded bg-[#1e1f22] p-2 font-mono text-xs text-zinc-300 my-1 overflow-x-auto max-w-full' },
      }),
```

- [ ] **Step 3: 검증**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: clean.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/chat/components/CodeBlockView.tsx apps/web/src/features/chat/components/ChatInput.tsx
git commit -m "feat(chat): 코드블록 언어 선택 드롭다운 (NodeView)"
```

---

## Task 4: 버블 메뉴 코드블록 토글

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatInput.tsx`

버블 메뉴에 코드블록 토글 버튼 추가(선택 라인 → 코드블록). ` ``` ` 입력룰은 유지.

- [ ] **Step 1: 버블 메뉴 버튼 추가**

`<BubbleMenu ...>` 내부, 링크 버튼 옆(또는 인라인 마크 버튼들 다음)에 코드블록 토글 추가:
```tsx
            <button type="button" onMouseDown={(e) => { e.preventDefault(); editor.chain().focus().toggleCodeBlock().run(); }} title="코드블록"
              className={`rounded px-1.5 py-0.5 text-xs ${editor.isActive('codeBlock') ? 'bg-zinc-600 text-white' : 'text-zinc-300 hover:bg-zinc-700 hover:text-white'}`}>{ '{ }' }</button>
```

- [ ] **Step 2: 검증**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: clean.

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/chat/components/ChatInput.tsx
git commit -m "feat(chat): 버블 메뉴에 코드블록 토글 추가"
```

---

## Task 5: 검증 + 런타임 QA

**Files:** (없음)

- [ ] **Step 1: 전체 verify**

Run: `pnpm verify`
Expected: lint+typecheck+test 통과(사전 환경 의존 `src/__tests__/api/admin.test.ts`는 서버 필요 — 무관 실패).

- [ ] **Step 2: dev 런타임 (chrome-devtools)**

1. 컴포저에서 ` ``` ` 입력 또는 선택 후 버블 코드블록 토글 → 코드블록 생성.
2. 코드 입력 시 **lowlight 하이라이트** 적용(색상).
3. 코드블록 **우상단 언어 select** → 언어 변경 시 하이라이트 갱신.
4. 전송 → 받는 화면(MarkdownContent)에서 **선택 언어로 하이라이트** + 복사 버튼.
5. 인라인 `code`(백틱)·기존 서식과 충돌 없음.

- [ ] **Step 3: 결과 보고** — UI 확인 불가 항목 명시.

---

## Self-Review (작성자 체크 완료)

**Spec coverage:** D1(lowlight)→Task 2; D2(언어 드롭다운 NodeView)→Task 3; D3(직렬화 언어)→Task 1; D4(버블 코드블록 토글)→Task 4. 렌더 측 변경 없음(스펙대로) ✅. 마이그레이션 없음 ✅.

**Type consistency:** `language` attr 명칭 Task 1(직렬화)·Task 3(NodeView updateAttributes)·CodeBlockLowlight 모두 `language` 일치. 직렬화기 fence 규칙(plaintext→언어 없음)과 NodeView 기본값(plaintext) 일치.

**Placeholder scan:** Task 3의 `ReactNodeViewProps` 타입명 확인 지시는 실제 설치 타입 확인 지점 — placeholder 아님. 나머지 코드 블록은 실제 코드.
