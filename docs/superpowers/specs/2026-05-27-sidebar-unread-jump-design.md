# 사이드바 안읽음 점프 버튼 설계 (위·아래)

> 작성: 2026-05-27 / 상태: 설계 확정(구현 대기)

## 배경 / 목표

채팅 좌측 사이드바는 채널·DM 목록이 길어지면 스크롤된다. 스크롤 밖(보이지 않는 영역)에 안읽음이 있으면 사용자가 놓치기 쉽다. Slack처럼, 스크롤 위/아래로 벗어난 안읽음이 있을 때 **플로팅 점프 버튼**을 띄우고, 클릭하면 가장 가까운 안읽음으로 스크롤한다.

## 동작 (확정)

- 스크롤 컨테이너 기준:
  - 뷰포트 **위로** 벗어난 안읽음 행이 있으면 **상단 플로팅 버튼**(`↑ 읽지 않은 항목`).
  - 뷰포트 **아래로** 벗어난 안읽음 행이 있으면 **하단 플로팅 버튼**(`↓ 읽지 않은 항목 더 보기`).
- 클릭 → 그 방향의 **가장 가까운 안읽음 행**을 부드럽게(smooth) 뷰포트로 스크롤(center). 반복 클릭 시 다음 안읽음으로 자연 진행.
- 점프 대상 = **안읽음 배지가 있는 모든 사이드바 행**:
  - 채널 행: 채널 메시지 안읽음(`unread>0`) 또는 스레드 답글 안읽음(`threadReplyUnread>0`).
  - DM 행: DM 안읽음(`dmUnread>0`).
  - **접힌 카테고리 헤더**: 집계 배지(`collapsedUnread>0`). (펼치기 전이라 채널 행이 없으므로 헤더가 대상.)
- 둘 다 없으면 버튼 없음(평소 무표시).

## 비목표

- 버튼에 안읽음 개수 표시(슬랙도 방향만 — 단순 pill 유지).
- 즐겨찾기/보이스 채널 등 안읽음 개념 없는 행은 대상 아님.
- 본문(채팅 메시지 리스트)의 점프는 범위 밖 — 사이드바 한정.

## 아키텍처 (작은 단위 분리)

### 1. 순수 함수 (DOM 비의존, 단위테스트 대상)
`apps/web/src/components/layout/sidebars/_lib.ts`(없으면 신규) 또는 사이드바 인접 _lib에:

```ts
export interface UnreadItemPos {
  /** 스크롤 콘텐츠 기준 상단 오프셋 (element.offsetTop) */
  top: number;
  /** top + element.offsetHeight */
  bottom: number;
}
export interface ScrollViewport {
  scrollTop: number;
  clientHeight: number;
}
export interface UnreadJumpResult {
  /** 뷰포트 위로 벗어난 안읽음 중 가장 가까운(아래쪽) 것의 index, 없으면 null */
  aboveIndex: number | null;
  /** 뷰포트 아래로 벗어난 안읽음 중 가장 가까운(위쪽) 것의 index, 없으면 null */
  belowIndex: number | null;
}

/**
 * items는 호출 순서(=DOM 순서) 그대로. 반환 index는 그 배열 기준.
 * - above: item.bottom <= viewport.scrollTop (완전히 위로 벗어남) 중 bottom 최대값.
 * - below: item.top >= viewport.scrollTop + viewport.clientHeight (완전히 아래로 벗어남) 중 top 최소값.
 */
export function computeUnreadJump(items: UnreadItemPos[], viewport: ScrollViewport): UnreadJumpResult;
```

### 2. 훅
`apps/web/src/components/layout/sidebars/useUnreadJump.ts`(신규):

```ts
export function useUnreadJump(scrollRef: React.RefObject<HTMLElement>): {
  hasAbove: boolean;
  hasBelow: boolean;
  jumpUp: () => void;
  jumpDown: () => void;
};
```
- 동작: `scrollRef.current.querySelectorAll('[data-unread-jump]')`로 안읽음 요소 수집 → 각 요소의 `{ top: offsetTop, bottom: offsetTop+offsetHeight }`와 `{ scrollTop, clientHeight }`로 `computeUnreadJump` 호출 → `hasAbove/hasBelow` state 갱신.
- `jumpUp/jumpDown`: 해당 index의 요소를 `scrollIntoView({ behavior: 'smooth', block: 'center' })`.
- 재계산 트리거: 컨테이너 `scroll`(passive)·`window resize`, 그리고 안읽음/접힘/채널·DM 목록 변화를 반영하기 위한 `ResizeObserver`(콘텐츠 높이 변화) 또는 의존성 기반 재계산. 구현은 scroll/resize 리스너 + `MutationObserver`(자식 변화)로 robust하게. 디바운스(예: rAF)로 과호출 방지.

### 3. 마킹 (data-unread-jump)
안읽음 행에 `data-unread-jump` 속성 부여:
- `SortableChannelItem`: `unread>0 || threadReplyUnread>0`일 때 행 루트에.
- DM `<li>`(또는 행 루트): `dmUnread>0`일 때.
- 접힌 카테고리 헤더 요소: `collapsedUnread>0`일 때.
(이미 각 컴포넌트가 unread 값을 prop으로 받으므로 속성 1줄 추가.)

### 4. UI (플로팅 버튼)
`ChatSidebar`의 스크롤 영역을 감싸는 relative 컨테이너에 absolute pill 2개:
- 상단: `hasAbove && <button onClick={jumpUp}>↑ 읽지 않은 항목</button>` (스크롤 영역 상단 중앙, top-2).
- 하단: `hasBelow && <button onClick={jumpDown}>↓ 읽지 않은 항목 더 보기</button>` (하단 중앙, bottom-2).
- 스타일: 기존 디자인 토큰(rounded-full, bg-zinc-700/배지색, shadow, backdrop-blur) 따름. `pointer-events-auto`, z-index는 목록 위.

## 에러/엣지

- 안읽음 요소 0개 → 둘 다 false(버튼 없음).
- 모두 뷰포트 안 → 둘 다 false.
- 컨테이너 미마운트(`scrollRef.current==null`) → no-op.
- 기존 scroll 리스너(스크롤 위치 sessionStorage persistence, ChatSidebar:235~249)와 **공존** — 별도 리스너 추가, 서로 간섭 없음.
- 모바일 사이드바도 동일 컴포넌트라 자동 적용.

## 테스트

- `computeUnreadJump` 단위테스트:
  1. items 빈 배열 → `{aboveIndex:null, belowIndex:null}`.
  2. 모든 item이 뷰포트 안 → 둘 다 null.
  3. 일부가 위로 벗어남(bottom<=scrollTop) → aboveIndex = 그중 bottom 최대 index, belowIndex null.
  4. 일부가 아래로 벗어남(top>=scrollTop+clientHeight) → belowIndex = 그중 top 최소 index, aboveIndex null.
  5. 위·아래 동시 → 둘 다 해당 index.
  6. 경계(딱 걸친 item)는 "벗어남" 아님으로 처리(부분 보임은 대상 아님).
- 훅/렌더는 기존 사이드바 테스트 패턴(있으면) 따름. DOM 측정부는 통합/수동 검증.

## 성공 기준

- 사이드바에 안읽음(채널·스레드답글·DM·접힌 카테고리)이 스크롤 밖에 있을 때 해당 방향 버튼이 뜨고, 클릭 시 가장 가까운 안읽음으로 스크롤된다.
- 모든 안읽음이 보이거나 안읽음이 없으면 버튼이 사라진다.
- 스크롤/안읽음 변화/접힘 토글 시 버튼 표시가 즉시 갱신된다.
- 기존 스크롤 위치 persistence·정렬·표시에 회귀 없음.
- `pnpm --filter @campfire/web typecheck/lint/test` 통과(`computeUnreadJump` 단위테스트 포함).
