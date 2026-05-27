# 사이드바 안읽음 점프 버튼 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 사이드바 스크롤 밖(위/아래)에 안읽음(채널·스레드답글·DM·접힌 카테고리)이 있을 때 방향별 플로팅 버튼을 띄우고, 클릭 시 가장 가까운 안읽음으로 스크롤한다.

**Architecture:** 순수 함수 `computeUnreadJump`(뷰포트 상대 좌표 → above/below index)가 판정 로직을 담고, 훅 `useUnreadJump`가 `[data-unread-jump]` 요소를 `getBoundingClientRect`로 측정해 호출한다. 안읽음 행에 `data-unread-jump` 속성을 붙이고, ChatSidebar 스크롤 영역에 플로팅 버튼 2개를 absolute로 얹는다.

**Tech Stack:** React, TypeScript, Tailwind, vitest.

**Spec:** `docs/superpowers/specs/2026-05-27-sidebar-unread-jump-design.md`

> 구현 정밀화: spec의 offsetTop/scrollTop 대신 **`getBoundingClientRect` 컨테이너 상대 좌표**를 쓴다(중첩 relative 컨테이너에서 offsetTop이 부정확하므로). 의도(뷰포트 밖 감지)는 동일.

---

### Task 1: 판정 순수 함수 `computeUnreadJump`

**Files:**
- Create: `apps/web/src/components/layout/sidebars/unread-jump.ts`
- Test: `apps/web/src/components/layout/sidebars/unread-jump.test.ts`

- [ ] **Step 1: 실패 테스트 작성** — `apps/web/src/components/layout/sidebars/unread-jump.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { computeUnreadJump } from './unread-jump';

// 각 item은 컨테이너 가시영역 상단(0) 기준 px. viewport.height = 가시 높이.
const H = 100;

describe('computeUnreadJump', () => {
  it('빈 목록 → 둘 다 null', () => {
    expect(computeUnreadJump([], { height: H })).toEqual({ aboveIndex: null, belowIndex: null });
  });

  it('모두 뷰포트 안 → 둘 다 null', () => {
    const items = [{ top: 10, bottom: 30 }, { top: 40, bottom: 60 }];
    expect(computeUnreadJump(items, { height: H })).toEqual({ aboveIndex: null, belowIndex: null });
  });

  it('위로 벗어남(bottom<=0) → aboveIndex = bottom 최대(가장 가까운), belowIndex null', () => {
    const items = [
      { top: -200, bottom: -150 }, // 멀리 위
      { top: -40, bottom: -10 },   // 가장 가까운 위 (bottom -10이 최대)
    ];
    expect(computeUnreadJump(items, { height: H })).toEqual({ aboveIndex: 1, belowIndex: null });
  });

  it('아래로 벗어남(top>=height) → belowIndex = top 최소(가장 가까운), aboveIndex null', () => {
    const items = [
      { top: 300, bottom: 330 }, // 멀리 아래
      { top: 110, bottom: 140 }, // 가장 가까운 아래 (top 110이 최소)
    ];
    expect(computeUnreadJump(items, { height: H })).toEqual({ aboveIndex: null, belowIndex: 1 });
  });

  it('위·아래 동시 → 각각 해당 index', () => {
    const items = [
      { top: -30, bottom: -5 },  // 위
      { top: 20, bottom: 50 },   // 보임
      { top: 120, bottom: 150 }, // 아래
    ];
    expect(computeUnreadJump(items, { height: H })).toEqual({ aboveIndex: 0, belowIndex: 2 });
  });

  it('경계: 일부만 보이는 항목은 벗어남 아님', () => {
    const items = [
      { top: -10, bottom: 5 },   // 상단 걸침(부분 보임) → 위 아님
      { top: 95, bottom: 110 },  // 하단 걸침(부분 보임) → 아래 아님
    ];
    expect(computeUnreadJump(items, { height: H })).toEqual({ aboveIndex: null, belowIndex: null });
  });
});
```

- [ ] **Step 2: 테스트 실행 → 실패** — Run: `pnpm --filter @campfire/web test unread-jump` → FAIL (module 없음).

- [ ] **Step 3: 구현** — `apps/web/src/components/layout/sidebars/unread-jump.ts`:

```ts
export interface UnreadItemRect {
  /** 컨테이너 가시영역 상단(0) 기준 px (getBoundingClientRect().top - containerRect.top) */
  top: number;
  /** 동일 기준 하단 px */
  bottom: number;
}

export interface UnreadJumpResult {
  /** 뷰포트 위로 완전히 벗어난 안읽음 중 가장 가까운(아래) 것의 index, 없으면 null */
  aboveIndex: number | null;
  /** 뷰포트 아래로 완전히 벗어난 안읽음 중 가장 가까운(위) 것의 index, 없으면 null */
  belowIndex: number | null;
}

/**
 * 가시영역(0 ~ height) 밖으로 완전히 벗어난 안읽음 항목을 찾는다.
 * - 위: bottom <= 0 (완전히 위). 그중 bottom 최대 = 가장 가까운 항목.
 * - 아래: top >= height (완전히 아래). 그중 top 최소 = 가장 가까운 항목.
 * 부분만 보이는(걸친) 항목은 "벗어남"으로 보지 않는다.
 */
export function computeUnreadJump(items: UnreadItemRect[], viewport: { height: number }): UnreadJumpResult {
  let aboveIndex: number | null = null;
  let aboveBottom = -Infinity;
  let belowIndex: number | null = null;
  let belowTop = Infinity;
  for (let i = 0; i < items.length; i++) {
    const it = items[i]!;
    if (it.bottom <= 0) {
      if (it.bottom > aboveBottom) { aboveBottom = it.bottom; aboveIndex = i; }
    } else if (it.top >= viewport.height) {
      if (it.top < belowTop) { belowTop = it.top; belowIndex = i; }
    }
  }
  return { aboveIndex, belowIndex };
}
```

- [ ] **Step 4: 테스트 실행 → 통과** — Run: `pnpm --filter @campfire/web test unread-jump` → 6 passed.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/components/layout/sidebars/unread-jump.ts apps/web/src/components/layout/sidebars/unread-jump.test.ts
git commit -m "feat(web): 사이드바 안읽음 점프 판정 순수함수 computeUnreadJump"
```

---

### Task 2: 훅 `useUnreadJump`

**Files:**
- Create: `apps/web/src/components/layout/sidebars/useUnreadJump.ts`

- [ ] **Step 1: 구현** — `apps/web/src/components/layout/sidebars/useUnreadJump.ts`:

```ts
import { useCallback, useEffect, useRef, useState } from 'react';
import { computeUnreadJump, type UnreadItemRect } from './unread-jump';

interface Measured {
  aboveIndex: number | null;
  belowIndex: number | null;
  els: HTMLElement[];
}

/**
 * scrollRef 컨테이너 안의 `[data-unread-jump]` 요소가 뷰포트 위/아래로 벗어났는지 측정.
 * scroll·resize·DOM 변화(MutationObserver) 시 rAF 디바운스로 재계산.
 */
export function useUnreadJump(scrollRef: React.RefObject<HTMLElement | null>): {
  hasAbove: boolean;
  hasBelow: boolean;
  jumpUp: () => void;
  jumpDown: () => void;
} {
  const [hasAbove, setHasAbove] = useState(false);
  const [hasBelow, setHasBelow] = useState(false);

  const measure = useCallback((): Measured => {
    const c = scrollRef.current;
    if (!c) return { aboveIndex: null, belowIndex: null, els: [] };
    const els = Array.from(c.querySelectorAll<HTMLElement>('[data-unread-jump]'));
    const cRect = c.getBoundingClientRect();
    const items: UnreadItemRect[] = els.map((el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top - cRect.top, bottom: r.bottom - cRect.top };
    });
    const { aboveIndex, belowIndex } = computeUnreadJump(items, { height: cRect.height });
    return { aboveIndex, belowIndex, els };
  }, [scrollRef]);

  const rafRef = useRef(0);
  useEffect(() => {
    const c = scrollRef.current;
    if (!c) return;
    const update = () => {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        const { aboveIndex, belowIndex } = measure();
        setHasAbove(aboveIndex !== null);
        setHasBelow(belowIndex !== null);
      });
    };
    update();
    c.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    const mo = new MutationObserver(update);
    mo.observe(c, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-unread-jump'] });
    return () => {
      cancelAnimationFrame(rafRef.current);
      c.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      mo.disconnect();
    };
  }, [measure, scrollRef]);

  const jumpUp = useCallback(() => {
    const { aboveIndex, els } = measure();
    if (aboveIndex !== null) els[aboveIndex]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [measure]);

  const jumpDown = useCallback(() => {
    const { belowIndex, els } = measure();
    if (belowIndex !== null) els[belowIndex]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [measure]);

  return { hasAbove, hasBelow, jumpUp, jumpDown };
}
```

- [ ] **Step 2: typecheck** — Run: `pnpm --filter @campfire/web typecheck` → exit 0.

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/components/layout/sidebars/useUnreadJump.ts
git commit -m "feat(web): useUnreadJump 훅 — 안읽음 요소 뷰포트 밖 감지 + 점프"
```

---

### Task 3: 안읽음 행에 `data-unread-jump` 마킹

**Files:**
- Modify: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx` (SortableChannelItem `<li>`, DM `<li>`)
- Modify: `apps/web/src/features/chat/components/ChannelCategoryHeader.tsx` (루트 요소)

- [ ] **Step 1: 채널 행** — `ChatSidebar.tsx`의 `SortableChannelItem` 루트 `<li ref={setNodeRef} style={style} className="group/ch relative" ...>` 에 속성 추가. 이 컴포넌트는 `unread`, `threadReplyUnread` prop을 받음:

```tsx
<li
  ref={setNodeRef}
  style={style}
  className="group/ch relative"
  data-unread-jump={(unread > 0 || threadReplyUnread > 0) ? '' : undefined}
  {...attributes}
  {...(isDraggable ? listeners : {})}
>
```

- [ ] **Step 2: DM 행** — `ChatSidebar.tsx`의 DM `<li key={dm.channelId} className="group/dm relative">` 에 추가 (`hasDmUnread`가 위에 정의돼 있음):

```tsx
<li key={dm.channelId} className="group/dm relative" data-unread-jump={hasDmUnread ? '' : undefined}>
```

- [ ] **Step 3: 접힌 카테고리 헤더** — `ChannelCategoryHeader.tsx`의 **최외곽 반환 요소**(루트)에 추가. 헤더가 접혔고 집계 안읽음이 있을 때만:

```tsx
// 루트 요소 (return의 최상위 wrapper)에:
data-unread-jump={collapsed && (collapsedUnread ?? 0) > 0 ? '' : undefined}
```
(루트 요소를 파일에서 확인 후 그 여는 태그에 속성 추가. 다른 속성/로직 변경 금지.)

- [ ] **Step 4: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/components/layout/sidebars/ChatSidebar.tsx src/features/chat/components/ChannelCategoryHeader.tsx` → exit 0 / 0 errors.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/components/layout/sidebars/ChatSidebar.tsx apps/web/src/features/chat/components/ChannelCategoryHeader.tsx
git commit -m "feat(web): 안읽음 사이드바 행에 data-unread-jump 마킹 (채널·DM·접힌 카테고리)"
```

---

### Task 4: ChatSidebar에 플로팅 버튼 배선

**Files:**
- Modify: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx`

- [ ] **Step 1: 훅 import + 호출** — ChatSidebar 컴포넌트 본문, `scrollRef`가 정의된 곳(~235행) 근처에:

```tsx
import { useUnreadJump } from './useUnreadJump';
// ... 컴포넌트 내부:
const { hasAbove, hasBelow, jumpUp, jumpDown } = useUnreadJump(scrollRef);
```

- [ ] **Step 2: 스크롤 영역을 relative 래퍼로 감싸고 버튼 추가** — 현재:
```tsx
      {/* 스크롤 영역 */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto">
        ...
      </div>
```
를 아래로 교체 (scroll div는 `h-full`로, 래퍼가 `flex-1 min-h-0 relative`):
```tsx
      {/* 스크롤 영역 + 안읽음 점프 버튼 */}
      <div className="relative flex-1 min-h-0">
        {hasAbove && (
          <button
            type="button"
            onClick={jumpUp}
            className="absolute left-1/2 top-2 z-20 -translate-x-1/2 flex items-center gap-1 rounded-full bg-[#f04747] px-3 py-1 text-[11px] font-semibold text-white shadow-lg hover:bg-[#d83c3c]"
          >
            ↑ 읽지 않은 항목
          </button>
        )}
        <div ref={scrollRef} className="h-full overflow-y-auto">
          ...기존 자식 그대로...
        </div>
        {hasBelow && (
          <button
            type="button"
            onClick={jumpDown}
            className="absolute left-1/2 bottom-2 z-20 -translate-x-1/2 flex items-center gap-1 rounded-full bg-[#f04747] px-3 py-1 text-[11px] font-semibold text-white shadow-lg hover:bg-[#d83c3c]"
          >
            ↓ 읽지 않은 항목 더 보기
          </button>
        )}
      </div>
```
주의: 기존 scroll div의 자식(LectureEntry, 즐겨찾기, ChannelSectionBody, 보이스, DM 등)은 그대로 유지. `flex-1`을 래퍼로 옮기고 scroll div는 `h-full overflow-y-auto`로. 기존 scroll persistence 리스너(scrollRef 사용)는 그대로 동작.

- [ ] **Step 3: typecheck + lint + 전체 사이드바 테스트**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/components/layout/sidebars/ChatSidebar.tsx` → exit 0.
Run: `pnpm --filter @campfire/web test ChatSidebar` (있으면) → 회귀 없음.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/components/layout/sidebars/ChatSidebar.tsx
git commit -m "feat(web): 사이드바 안읽음 점프 플로팅 버튼(위·아래) 배선"
```

---

### Task 5: 검증

**Files:** 없음

- [ ] **Step 1: 단위·정적 검증**

Run: `pnpm --filter @campfire/web test unread-jump && pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint` → 통과(기존 무관 경고 제외).

- [ ] **Step 2: 회귀 확인 — 스크롤 persistence** — `scrollRef`가 여전히 스크롤 div를 가리키고 sessionStorage 스크롤 저장/복원이 동작하는지(ChatSidebar:235~249 로직) 코드 확인. scroll div가 래퍼 안으로 이동했지만 ref는 동일 요소라 무영향.

- [ ] **Step 3: (배포 후 런타임, 별도) 수동 검증** — chrome-devtools: 안읽음 DM/채널을 만들어 사이드바를 길게 한 뒤 스크롤, 위/아래 버튼 표시·클릭 점프·접힌 카테고리 안읽음·모두 보일 때 버튼 사라짐 확인. (배포는 사용자 요청 시.)

---

## 자체 검토 메모 (작성자)

- **Spec 커버리지**: 판정=Task1, 측정/점프 훅=Task2, 대상 마킹(채널·DM·접힌헤더)=Task3, 양방향 버튼 UI=Task4, 검증=Task5. 비목표(개수 미표시·본문 제외) 준수.
- **타입 일관성**: `computeUnreadJump(items, {height})→{aboveIndex,belowIndex}`·`UnreadItemRect{top,bottom}`·`useUnreadJump(scrollRef)→{hasAbove,hasBelow,jumpUp,jumpDown}` 시그니처가 Task1/2/4에서 일치.
- **함정**: commitlint subject 대문자 라틴 시작 거부(걸리면 한글). offsetTop 대신 getBoundingClientRect 사용(중첩 relative). 스크롤 div를 래퍼로 감쌀 때 `flex-1`→래퍼, scroll div `h-full`로 옮겨 레이아웃 보존.
