# 컴포저 서식 + DM 진입 재설계 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 새 DM `+`버튼/팝업 제거 후 멤버 목록에 검색 추가, 상시 서식 툴바를 슬랙식 선택-버블 메뉴로 전환(슬림 컴포저 복원).

**Architecture:** Tier1(#304)의 T8(새 DM) 되돌리기 + T5(서식 툴바) 재작업. tiptap v3 `BubbleMenu`(`@tiptap/react/menus`, 새 패키지 불필요)로 인라인 서식 플로팅. DB 마이그레이션 없음.

**Tech Stack:** TypeScript strict, React + Tailwind, tiptap v3, vitest.

**Spec:** `docs/superpowers/specs/2026-05-23-chat-composer-dm-redesign-design.md`

---

## Task 1: 새 DM 기능 제거 (T8 되돌리기)

**Files:**
- Delete: `apps/web/src/features/chat/components/NewDmPicker.tsx`
- Modify: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx`

- [ ] **Step 1: NewDmPicker 삭제 + import/상태/렌더 제거**

`ChatSidebar.tsx`에서:
- line 11 `import { NewDmPicker } from '@/features/chat/components/NewDmPicker';` 삭제.
- line 128 `const [dmPickerOpen, setDmPickerOpen] = useState(false);` 삭제.
- DM 섹션 헤더(현재 lines 348-362)를 다음으로 교체(헤더 항상렌더+`+`버튼 → 원래대로 목록 있을 때만, `+` 없음):
```tsx
        {/* DM 섹션 — 목록이 1건 이상일 때만 표시 */}
        {dmList.length > 0 && (
          <div className="px-2 py-2">
            <button
              onClick={() => setDmCollapsed((v) => !v)}
              className="flex w-full items-center gap-1 px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 hover:text-zinc-300"
            >
              {dmCollapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
              <span>다이렉트 메시지</span>
            </button>

            {!dmCollapsed && dmList.length > 0 && (
```
  (이 교체는 기존 `{selectedClassId && (` 래퍼 div와 `<div className="flex items-center">`+`+`버튼을 제거하고, `{!dmCollapsed && dmList.length > 0 && (` 목록 블록은 그대로 이어지게 한다. 닫는 괄호 균형 주의 — 기존 `selectedClassId` 래퍼의 닫는 `)}`가 `dmList.length > 0` 래퍼 닫기로 1:1 대응.)
- NewDmPicker 렌더 블록(현재 lines 447-449 `{dmPickerOpen && selectedClassId && (<NewDmPicker .../>)}`) 삭제.
- `Plus` import는 다른 곳(채널 만들기 등, line ~766)에서 사용하므로 **유지**.

- [ ] **Step 2: 파일 삭제**

```bash
git rm apps/web/src/features/chat/components/NewDmPicker.tsx
```

- [ ] **Step 3: 검증**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: clean (NewDmPicker 참조 잔존 없음, 미사용 import 없음).

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/components/layout/sidebars/ChatSidebar.tsx apps/web/src/features/chat/components/NewDmPicker.tsx
git commit -m "revert(chat): 새 DM 버튼·검색 팝업 제거 (멤버 목록 검색으로 대체)"
```

---

## Task 2: 멤버 목록 검색 추가

**Files:**
- Modify: `apps/web/src/features/chat/components/MemberPanel.tsx`

패널 상단 검색 입력 → 이름으로 클라이언트 필터. 멤버 클릭은 현행(프로필 팝업) 유지.

- [ ] **Step 1: 검색 state + 필터**

`MemberPanel.tsx`에서 `useState`로 `query` 추가(다른 state 옆):
```tsx
  const [query, setQuery] = useState('');
```
`grouped` 계산(현재 line 108)을 필터된 멤버 기준으로 변경:
```tsx
  const q = query.trim().toLowerCase();
  const visibleMembers = q ? members.filter((m) => m.name.toLowerCase().includes(q)) : members;
  const grouped = groupMembersByRole(visibleMembers);
  const sortedRoles = sortRoleKeysByOrder(Object.keys(grouped), ROLE_ORDER);
```
(`members`의 항목 타입에 `name` 필드 존재 — 현재 MemberItem이 `m.name` 사용. 확인 후 사용.)

- [ ] **Step 2: 검색 입력 렌더**

`<div className="px-2 py-2">`(line 120) 여는 태그 바로 다음, `{isLoading && ...}` 위에 추가:
```tsx
        <div className="px-1 pb-2">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="멤버 검색…"
            className="w-full rounded bg-zinc-800 px-2 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:ring-1 focus:ring-orange-500"
          />
        </div>
        {!isLoading && q && sortedRoles.length === 0 && (
          <p className="px-2 py-4 text-center text-xs text-zinc-500">검색 결과 없음</p>
        )}
```

- [ ] **Step 3: 검증**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: clean. (멤버 클릭 onClick/onMemberClick 동작은 변경 없음 — 프로필 팝업 유지.)

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/chat/components/MemberPanel.tsx
git commit -m "feat(chat): 멤버 목록 검색 (이름 필터, 클릭은 프로필 팝업 유지)"
```

---

## Task 3: 서식 툴바 → 버블 메뉴 (T5 재작업)

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatInput.tsx`

상시 툴바 행 제거(슬림 복원) + tiptap `BubbleMenu`로 선택 시 인라인 서식(굵게/기울임/취소선/코드/링크).

- [ ] **Step 1: 상시 툴바 행 제거**

`ChatInput.tsx` lines 533-551의 `{editor && (<div className="flex items-center gap-0.5 border-b border-zinc-700/40 px-3 py-1">...</div>)}` 블록 **전체 삭제**(`<div className="rounded-lg bg-[#40444b]">` 다음에 곧바로 `<div className="flex items-center gap-1.5 px-3 py-1.5">` 액션바가 오도록).

- [ ] **Step 2: BubbleMenu import**

import 추가:
```ts
import { BubbleMenu } from '@tiptap/react/menus';
```
> 참고: `@tiptap/react/menus`는 v3 서브패스이며 `@tiptap/extension-bubble-menu`가 `@tiptap/react` 의존성으로 이미 설치돼 있어 새 top-level 패키지 불필요. 만약 import/타입 해석이 실패하면 `pnpm --filter @campfire/web add @tiptap/extension-bubble-menu@^3.22.4` 후 동일 import 사용. **설치 전 먼저 `@tiptap/react/menus`에서 BubbleMenu가 export되는지(이미 확인됨) + 정확한 props(`editor`, `shouldShow`, `options`)를 설치된 d.ts로 확인**할 것.

- [ ] **Step 3: BubbleMenu 렌더**

컴포저 JSX 안(예: `<div className="rounded-lg bg-[#40444b]">` 내부 최상단 또는 EditorContent 근처), `editor`가 있을 때 렌더:
```tsx
        {editor && (
          <BubbleMenu editor={editor} className="flex items-center gap-0.5 rounded-lg border border-zinc-700 bg-[#232428] px-1 py-0.5 shadow-xl">
            {([
              ['bold', '굵게', () => editor.chain().focus().toggleBold().run(), 'B'],
              ['italic', '기울임', () => editor.chain().focus().toggleItalic().run(), 'I'],
              ['strike', '취소선', () => editor.chain().focus().toggleStrike().run(), 'S'],
              ['code', '코드', () => editor.chain().focus().toggleCode().run(), '<>'],
            ] as const).map(([mark, title, cmd, label]) => (
              <button key={mark} type="button" onMouseDown={(e) => { e.preventDefault(); cmd(); }} title={title}
                className={`rounded px-1.5 py-0.5 text-xs ${editor.isActive(mark) ? 'bg-zinc-600 text-white' : 'text-zinc-300 hover:bg-zinc-700 hover:text-white'}`}>
                {label}
              </button>
            ))}
            <button type="button" onMouseDown={(e) => { e.preventDefault(); const url = window.prompt('링크 URL'); if (url) editor.chain().focus().setLink({ href: url }).run(); }} title="링크"
              className={`rounded px-1.5 py-0.5 text-xs ${editor.isActive('link') ? 'bg-zinc-600 text-white' : 'text-zinc-300 hover:bg-zinc-700 hover:text-white'}`}>🔗</button>
          </BubbleMenu>
        )}
```
> v3 BubbleMenu는 기본적으로 **비어있지 않은 텍스트 선택**에서만 표시된다(기본 shouldShow). 별도 `shouldShow` 불필요. 만약 v3 시그니처가 `options` 등을 요구하면 설치된 타입에 맞춰 최소 props로 조정(placement 기본값 사용). `Link` 확장은 이미 등록돼 있음(유지).

- [ ] **Step 4: 검증**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: clean. 상시 툴바 행이 사라지고 BubbleMenu만 남음.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/chat/components/ChatInput.tsx apps/web/package.json pnpm-lock.yaml
git commit -m "feat(chat): 서식 툴바를 선택-버블 메뉴로 전환 (슬림 컴포저 복원)"
```
(패키지 추가가 없었으면 package.json/pnpm-lock.yaml은 제외.)

---

## Task 4: 검증 + 런타임 QA

**Files:** (없음)

- [ ] **Step 1: 전체 verify**

Run: `pnpm verify`
Expected: lint+typecheck+test 통과(사전 환경 의존 `src/__tests__/api/admin.test.ts`는 서버 필요 — 무관 실패).

- [ ] **Step 2: dev 런타임 (chrome-devtools)**

1. **새 DM 제거**: 사이드바 DM 헤더에 `+` 버튼 없음. NewDmPicker 안 뜸.
2. **멤버 검색**: 멤버 패널 상단 검색창 → 이름 입력 시 필터, 멤버 클릭 시 프로필 팝업.
3. **버블 메뉴**: 컴포저에 상시 툴바 없음(슬림). 텍스트 입력 후 **선택(드래그)** 하면 선택 위에 굵게/기울임/취소선/코드/링크 버블 표시 → 굵게 적용 → 전송 → `<strong>` 렌더. 링크도 동일.

- [ ] **Step 3: 결과 보고** — UI 확인 불가 항목 명시.

---

## Self-Review (작성자 체크 완료)

**Spec coverage:** (1) 새 DM 제거 → Task 1 ✅; (2) 멤버 검색 → Task 2 ✅(클릭=프로필 팝업 유지); (3) 서식 툴바→버블 메뉴 → Task 3 ✅(인라인 마크만, 리스트 제외, Link 유지). 마이그레이션 없음 ✅.

**Type consistency:** BubbleMenu from `@tiptap/react/menus`(설치 확인됨), editor.chain() 명령은 T5와 동일. Link 직렬화는 기존 유지(회귀 테스트 존재).

**Placeholder scan:** Task 3의 "v3 props 설치 타입 확인" 지시는 실제 검증 지점(installed d.ts) — placeholder 아님. Task 1의 닫는 괄호 균형 주의도 실제 편집 지점 안내.
