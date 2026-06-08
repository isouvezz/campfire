# 메시지 점프 파이프라인 수정 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "특정 메시지로 점프"의 두 오동작 — ① 과거 메시지로 점프 시 스크롤이 목표 전에 멈춤(스크롤 race), ② 하이라이트가 도착 전에 끝남(출발 시점 트리거 + CSS/JS 시간 불일치) — 를 고친다.

**Architecture:** `MessageList.tsx`의 두 스크롤 effect("초기 로드 시 하단 스크롤" vs "target-scroll")가 `isLoading→false`에 동시 발동·경쟁하던 것을 `pendingJumpRef`로 조정(점프 중 하단 스크롤 양보)하고, target-scroll을 **poll-until-stable 도착 감지 헬퍼**로 바꿔 스크롤이 정착한 *후* 하이라이트를 켠다. 하이라이트 JS 게이트를 CSS 애니메이션(2s)에 맞춘다. 프론트만, 백엔드 변경 없음(around-message context 엔드포인트는 이미 존재).

**Tech Stack:** Next.js 14, React, TypeScript strict, Tailwind, Vitest(jsdom). 신규 의존성 없음.

**Spec:** `docs/superpowers/specs/2026-06-08-message-jump-pipeline-design.md`

**조사 메모(origin/main 기준):**
- `apps/web/src/features/chat/components/MessageList.tsx`: 하단스크롤 effect(L763-797, deps `[isLoading, sorted.length, channelId]`), target-scroll effect(L871-897, deps `[targetMessageId, scrollNonce, isLoading, sorted, toast]`). refs: `scrollRef`(컨테이너 L710), `isInitialScrollDoneRef`/`setIsInitialScrollDone`(가시성 게이트 L728-729), `scrolledForTargetRef`(dedupe), `highlightId`/`setHighlightId`(L714). `scrollDedupeKey`/`MESSAGE_HIGHLIGHT_DURATION_MS`는 `./_lib`.
- `apps/web/src/features/chat/components/_lib.ts`: `MESSAGE_HIGHLIGHT_DURATION_MS = 4000`(L396), `scrollDedupeKey`(L576), `isHighlighted → 'animate-highlight-flash'`(L464).
- `apps/web/src/app/globals.css`: `.animate-highlight-flash { animation: highlight-flash 2s ease-in-out; }`(L210-212), keyframe 0%/100% transparent(L206-209).

작업 디렉토리: `/Users/simu/Documents/GitHub/campfire/.claude/worktrees/jump-fix`. (의존성 없으면 `pnpm install --prefer-offline` 후 `pnpm db:generate`.)

---

## File Structure

| 파일 | 변경 | 책임 |
|---|---|---|
| `apps/web/src/features/chat/components/_lib.ts` | 수정 | `MESSAGE_HIGHLIGHT_DURATION_MS`를 CSS(2000ms)에 일치 |
| `apps/web/src/features/chat/components/_lib.test.ts` | 수정 | 위 상수 회귀 테스트 |
| `apps/web/src/features/chat/components/MessageList.tsx` | 수정 | poll-until-stable 도착 헬퍼 + `pendingJumpRef`(하단스크롤 양보) + target-scroll을 도착-게이팅으로 재작성 |

---

## Task 1: 하이라이트 시간 CSS 일치 (2000ms)

**Files:**
- Modify: `apps/web/src/features/chat/components/_lib.ts`
- Modify: `apps/web/src/features/chat/components/_lib.test.ts`

- [ ] **Step 1: 회귀 테스트 추가(실패 유도)**

`_lib.test.ts`에 추가(`MESSAGE_HIGHLIGHT_DURATION_MS` import 필요 시 상단 import에 추가):

```ts
import { MESSAGE_HIGHLIGHT_DURATION_MS } from './_lib';

describe('MESSAGE_HIGHLIGHT_DURATION_MS', () => {
  it('CSS highlight-flash 애니메이션(2000ms)과 일치 — 깜빡임이 잘리거나 늘어지지 않게', () => {
    expect(MESSAGE_HIGHLIGHT_DURATION_MS).toBe(2000);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test features/chat/components/_lib`
Expected: FAIL — 현재 값 4000.

- [ ] **Step 3: 상수 수정**

`_lib.ts` L396:
```ts
export const MESSAGE_HIGHLIGHT_DURATION_MS = 4000;
```
를 다음으로:
```ts
/** 하이라이트 클래스 유지 시간 — globals.css `.animate-highlight-flash` 애니메이션(2s)과 일치시켜
 *  깜빡임이 도중에 잘리거나(짧으면) 끝난 뒤 잔류(길면)하지 않게 한다. */
export const MESSAGE_HIGHLIGHT_DURATION_MS = 2000;
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test features/chat/components/_lib`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/chat/components/_lib.ts apps/web/src/features/chat/components/_lib.test.ts
git commit -m "fix(chat): 메시지 하이라이트 유지시간을 CSS 애니메이션(2s)에 일치"
```

---

## Task 2: poll-until-stable 도착 감지 헬퍼

**Files:**
- Modify: `apps/web/src/features/chat/components/MessageList.tsx`

scrollIntoView(smooth) 후 컨테이너 `scrollTop`이 안정될 때까지 rAF로 감시하고, 안정(또는 타임아웃) 시 `onArrive`를 호출하는 헬퍼를 추가한다. 모바일 WebView 포함 견고.

- [ ] **Step 1: 헬퍼 함수 추가**

`MessageList.tsx`의 컴포넌트 함수 **바깥**(파일 상단, import 아래)에 추가:

```tsx
/**
 * el을 부드럽게 가운데로 스크롤하고, 스크롤이 "정착"하면(scrollTop이 3프레임 연속 안정) onArrive 호출.
 * scrollend 이벤트는 Safari 17.4+/구형 WebView 미지원이라, rAF 폴링으로 브라우저·WebView 무관하게 감지.
 * 무한 폴링 방지 위해 timeoutMs(기본 1500) 가드 — 타임아웃 시에도 onArrive 1회 호출.
 * 반환: 취소 함수(언마운트/재점프 시 호출).
 */
function scrollToCenterAndWait(
  el: HTMLElement,
  container: HTMLElement,
  onArrive: () => void,
  timeoutMs = 1500,
): () => void {
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  let rafId = 0;
  let stableFrames = 0;
  let lastTop = container.scrollTop;
  const start = performance.now();
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    onArrive();
  };
  const tick = () => {
    const top = container.scrollTop;
    if (Math.abs(top - lastTop) < 1) stableFrames += 1;
    else { stableFrames = 0; lastTop = top; }
    if (stableFrames >= 3 || performance.now() - start > timeoutMs) { finish(); return; }
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
  return () => { done = true; cancelAnimationFrame(rafId); };
}
```

- [ ] **Step 2: 타입체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0 (헬퍼는 아직 미사용 — eslint `no-unused-vars`가 함수 선언엔 보통 관대하나, 경고 시 Task 4에서 사용되므로 무시 가능. 사용은 Task 4).

> `performance.now()`는 앱 코드에서 정상 사용 가능.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/features/chat/components/MessageList.tsx
git commit -m "feat(chat): 스크롤 도착 감지(poll-until-stable) 헬퍼 추가"
```

---

## Task 3: 점프 중 하단 스크롤 양보 (pendingJumpRef)

**Files:**
- Modify: `apps/web/src/features/chat/components/MessageList.tsx`

`isLoading→false` 시 "하단 스크롤" effect가 점프 스크롤과 경쟁하던 것을 제거. 점프 활성 동안 하단 스크롤을 양보하되, 리스트 가시성 게이트(`isInitialScrollDone`)는 풀어 화면이 숨김으로 박히지 않게 한다.

- [ ] **Step 1: `pendingJumpRef` 선언 + "점프 시작 표시" effect 추가**

`isInitialScrollDoneRef` 선언(L729) 근처에 ref 추가:
```tsx
  // 점프(특정 메시지로 스크롤) 진행 중 — 하단 스크롤 effect가 양보하도록 신호. 도착 시 해제.
  const pendingJumpRef = useRef(false);
```

그리고 **"초기 로드 완료 시 하단 스크롤" effect(L763)보다 위(앞)**에 다음 effect를 추가(선언 순서가 곧 실행 순서라, 하단스크롤 effect가 같은 커밋에서 이 값을 보게 함):
```tsx
  // 점프 요청이 들어오면 즉시 pending 표시 — 같은 커밋에서 하단스크롤 effect가 이를 보고 양보.
  useEffect(() => {
    if (targetMessageId) pendingJumpRef.current = true;
  }, [targetMessageId, scrollNonce]);
```

> 주의: 이 effect는 반드시 하단스크롤 effect보다 **앞에** 선언되어야 한다. (React는 effect를 선언 순서대로 실행.)

- [ ] **Step 2: 하단스크롤 effect에 양보 가드 추가**

"초기 로드 완료 시 하단 스크롤" effect(L764-)의 본문 맨 앞(`if (!isLoading && sorted.length > 0 && scrollRef.current) {` 바로 다음 줄)에 추가:
```tsx
      // 점프 진행 중이면 하단 강제 스크롤 양보 — 점프 effect가 위치를 잡는다.
      // 단 리스트 가시성 게이트는 풀어(숨김 방지) 점프가 화면에 보이게 한다.
      if (pendingJumpRef.current) {
        if (!isInitialScrollDoneRef.current) {
          isInitialScrollDoneRef.current = true;
          setIsInitialScrollDone(true);
        }
        return;
      }
```

(즉 기존 `const el = scrollRef.current;` 위에 들어간다.)

- [ ] **Step 3: 타입체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: exit 0.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/features/chat/components/MessageList.tsx
git commit -m "fix(chat): 점프 중 하단 스크롤 양보(pendingJumpRef) — 스크롤 race 제거"
```

---

## Task 4: target-scroll을 도착-게이팅으로 재작성

**Files:**
- Modify: `apps/web/src/features/chat/components/MessageList.tsx`

target-scroll effect의 "출발 시점에 하이라이트" 블록을 헬퍼 기반 "도착 후 하이라이트 + pending 해제"로 교체. 요소가 없으면 dedupe를 찍지 않아(현 코드 유지) 컨텍스트 로드 후 재시도된다.

- [ ] **Step 1: effect 내부 rAF 블록 교체**

현재 target-scroll effect(L871-897)에서 `scrolledForTargetRef.current = scrollKey;`부터 effect의 `}, [targetMessageId, ...]` 직전까지(rAF + setHighlight + cleanup) 다음으로 교체:

기존:
```tsx
    scrolledForTargetRef.current = scrollKey;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    requestAnimationFrame(() => {
      const el = document.getElementById(`msg-${targetMessageId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightId(targetMessageId);
        timerId = setTimeout(() => setHighlightId(null), MESSAGE_HIGHLIGHT_DURATION_MS);
      }
    });
    return () => {
      if (timerId !== null) clearTimeout(timerId);
    };
```
교체:
```tsx
    const el = document.getElementById(`msg-${targetMessageId}`);
    const container = scrollRef.current;
    if (!el || !container) return; // 아직 DOM에 없음 — dedupe 찍지 않고 다음 렌더(요소 등장)에서 재시도

    scrolledForTargetRef.current = scrollKey;
    let highlightTimer: ReturnType<typeof setTimeout> | null = null;
    let restartRaf = 0;
    const cancelScroll = scrollToCenterAndWait(el, container, () => {
      // 스크롤 정착 후 — 그때 하이라이트를 켠다(출발이 아니라 도착 시점).
      pendingJumpRef.current = false;
      // 같은 메시지로 재점프 시에도 애니메이션이 재시작되도록 한 프레임 off 후 on.
      setHighlightId(null);
      restartRaf = requestAnimationFrame(() => {
        setHighlightId(targetMessageId);
        highlightTimer = setTimeout(() => setHighlightId(null), MESSAGE_HIGHLIGHT_DURATION_MS);
      });
    });
    return () => {
      cancelScroll();
      cancelAnimationFrame(restartRaf);
      if (highlightTimer !== null) clearTimeout(highlightTimer);
    };
```

> `scrollToCenterAndWait`(Task 2)·`pendingJumpRef`(Task 3)는 이미 정의됨. effect deps(`[targetMessageId, scrollNonce, isLoading, sorted, toast]`)는 그대로 — `sorted` 덕에 요소 등장 시 재실행.

- [ ] **Step 2: 타입체크 + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/chat/components/MessageList.tsx`
Expected: exit 0. (미사용 import 없는지 — `requestAnimationFrame`은 전역, `MESSAGE_HIGHLIGHT_DURATION_MS`·`scrollDedupeKey` 여전히 사용.)

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/features/chat/components/MessageList.tsx
git commit -m "fix(chat): 점프 하이라이트를 스크롤 도착 후 트리거 + 요소 등장까지 재시도"
```

---

## Task 5: 검증 + 런타임 + PR

**Files:** 없음(검증).

- [ ] **Step 1: 전체 검증**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test features/chat/components/_lib && pnpm --filter @campfire/web build`
Expected: typecheck 0, 테스트 통과, build 성공.

- [ ] **Step 2: 변경 범위 점검**

Run: `git diff origin/main --stat`
Expected: `_lib.ts`, `_lib.test.ts`, `MessageList.tsx`(+ 스펙·플랜 문서). 백엔드/금지영역 미수정.

- [ ] **Step 3: 런타임 검증(배포 후, chrome-devtools)**

이 변경은 시각/스크롤 동작이라 단위 테스트로 외관 보장 불가 → 운영에서 점프 진입점별 확인:
1. **가까운(이미 로드된) 메시지**로 점프 — 즉시 가운데 정착 + 도착 후 깜빡임 1회.
2. **과거 미로드 메시지**로 점프(스레드 목록·답장 인용·`?msg=` permalink) — 컨텍스트 로드 후 **목표까지 끝까지 스크롤(중간에 안 멈춤)** + 도착 후 깜빡임.
3. **윈도우 끝**에 가까운 메시지 — 멈춤/에러 없이 도착 처리.
4. **같은 메시지 재점프** — 다시 스크롤 + 깜빡임 재생.
5. **모바일**(360px 에뮬) — 동일하게 정착 후 깜빡임.
6. 회귀: 점프 없이 채널 입장 시 **하단 스크롤 정상**, 신규 메시지 자동 하단 스크롤 정상.

- [ ] **Step 4: push + PR**

```bash
git push -u origin fix/message-jump-pipeline
gh pr create --base main --title "fix(chat): 메시지 점프 스크롤·하이라이트 타이밍 수정" --body "$(cat <<'EOF'
## 문제
특정 메시지로 점프(스레드 목록·permalink·검색·답장 인용 공유 파이프라인) 시 ① 과거 미로드 메시지로 점프하면 스크롤이 목표 전에 멈추고, ② 하이라이트가 도착 전에 끝남.

## 원인
- `isLoading→false` 시 "하단 스크롤" effect와 "target-scroll" effect가 동시 발동·경쟁 → 멈춤.
- 하이라이트를 스크롤 출발 시점에 켜고, CSS(2s) vs JS(4s) 불일치 → 도착 전 종료.

## 해결 (프론트만)
- `pendingJumpRef`로 점프 중 하단 스크롤 양보(가시성 게이트는 유지).
- target-scroll을 **poll-until-stable 도착 감지** 헬퍼로 — 스크롤 정착 후 하이라이트 트리거(재점프 시 재생 보장).
- 하이라이트 JS 유지시간을 CSS(2000ms)에 일치.
- 요소 미존재 시 dedupe 안 찍고 컨텍스트 로드 후 재시도.

백엔드 변경 없음(around-message context 엔드포인트 기존 활용).

## 검증
typecheck/build/단위테스트 통과. ⚠️ 시각/스크롤 변경이라 **배포 후 런타임 검증**(가까운/과거미로드/윈도우끝/재점프/모바일) 필요.

스펙: \`docs/superpowers/specs/2026-06-08-message-jump-pipeline-design.md\`

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

---

## Self-Review 결과

- **Spec 커버리지**: 도착감지 poll-until-stable(T2), 하단스크롤 race 양보 pendingJumpRef(T3), 도착 게이팅 하이라이트(T4), CSS/JS 시간 일치(T1), 요소 등장 재시도(T4 — dedupe 안 찍음), 윈도우 끝(헬퍼의 안정 감지로 자연 처리), 재점프 재생(T4 off→on) — 모두 태스크 매핑.
- **비범위 명시**: 같은-id 재점프 시 **요소가 paged-out된 경우의 컨텍스트 재fetch**는 미포함(흔치 않음 — nonce가 useMessages에 전달 안 됨). 답글(reply) id 직접 점프(컨텍스트 top-level만)·페이지네이션 개편도 비범위. 스펙과 일치(스펙은 "필요하면" 조건부).
- **Placeholder 스캔**: 모든 코드 단계에 완전한 코드. 없음.
- **타입 일관성**: `scrollToCenterAndWait(el, container, onArrive, timeoutMs?)`(T2 정의) ↔ T4 호출 일치. `pendingJumpRef`(T3 정의) ↔ T3/T4 사용. `MESSAGE_HIGHLIGHT_DURATION_MS`(T1) ↔ T4 사용. effect 선언 순서(set-pending → 하단스크롤 → target-scroll) 명시.
- **주의**: T2-T4는 DOM/rAF/effect라 단위 테스트 외관 보장 불가 → typecheck/build + **런타임 검증**(T5 Step3)이 1차 판정. T1만 순수 단위 테스트.
