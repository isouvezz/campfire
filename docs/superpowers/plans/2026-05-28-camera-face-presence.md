# 얼굴인식 기반 자동 presence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 카메라 켠 상태에서 얼굴 인식 여부로 본인 presence를 자동 구동한다 — 얼굴 감지=온라인(즉시), 연속 1분 미감지=자리 비움, 카메라/토글 OFF=기존 활동 기반 auto-idle.

**Architecture:** `useFaceOverlay`의 detected/absent를 카메라 스토어 `facePresent(true/false/null)`로 노출하고, AppShell의 `useFacePresence` 컨트롤러가 이를 1분 디바운스로 상태에 매핑(기존 `user-status-change`+`PATCH /users/me` 재사용). 얼굴 구동 중엔 `useAutoIdle`을 `paused`로 정지. `facePresent !== null`이 곧 "카메라 ON + 얼굴 토글 ON" 게이트.

**Tech Stack:** Next.js 14, React, TypeScript(strict, `noPropertyAccessFromIndexSignature`), zustand, vitest.

**Spec:** `docs/superpowers/specs/2026-05-28-camera-face-presence-design.md`

---

## 파일 구조

- **Create**
  - `apps/web/src/features/camera/lib/face-presence.ts` (+ `face-presence.test.ts`) — `decideFacePresenceAction`, `FACE_AWAY_MS`.
  - `apps/web/src/features/camera/hooks/useReportFacePresence.ts` — FaceOverlayStatus → 스토어 반영(+언마운트 null).
  - `apps/web/src/features/camera/hooks/useFacePresence.ts` — facePresent → 상태 액션(1분 타이머).
- **Modify**
  - `apps/web/src/features/camera/store.ts` — `facePresent` + `setFacePresent`.
  - `apps/web/src/features/camera/components/CameraPiP.tsx` — `useReportFacePresence(faceState.status)`.
  - `apps/web/src/features/video/components/VideoRoom.tsx` (PiPView) — 동일.
  - `apps/web/src/hooks/useAutoIdle.ts` (+ `useAutoIdle.test.ts`) — `paused?` 옵션.
  - `apps/web/src/components/layout/AppShell.tsx` — `applyAutoStatus` 추출 + `useFacePresence` + `useAutoIdle({ paused })`.

순수 로직(T1)·useAutoIdle paused(T3)는 TDD. 훅/컴포넌트/AppShell 배선은 완전 코드 + typecheck/lint, 런타임은 배포/로컬 카메라.

---

## Task 1: presence 결정 순수 함수 (TDD)

**Files:**
- Create: `apps/web/src/features/camera/lib/face-presence.ts`
- Test: `apps/web/src/features/camera/lib/face-presence.test.ts`

- [ ] **Step 1: 실패하는 테스트 작성** — `apps/web/src/features/camera/lib/face-presence.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { decideFacePresenceAction, FACE_AWAY_MS } from './face-presence';

describe('decideFacePresenceAction', () => {
  it('dnd/invisible은 자동 전환 안 함', () => {
    expect(decideFacePresenceAction(true, 'dnd', 0)).toBeNull();
    expect(decideFacePresenceAction(false, 'invisible', FACE_AWAY_MS + 1)).toBeNull();
  });

  it('facePresent null이면 무동작(활동 기반에 위임)', () => {
    expect(decideFacePresenceAction(null, 'online', 0)).toBeNull();
    expect(decideFacePresenceAction(null, 'idle', FACE_AWAY_MS + 1)).toBeNull();
  });

  it('얼굴 감지 → online (이미 online이면 null)', () => {
    expect(decideFacePresenceAction(true, 'idle', 0)).toBe('ONLINE');
    expect(decideFacePresenceAction(true, 'online', 0)).toBeNull();
  });

  it('얼굴 미감지 1분 미만 → null', () => {
    expect(decideFacePresenceAction(false, 'online', 0)).toBeNull();
    expect(decideFacePresenceAction(false, 'online', FACE_AWAY_MS - 1)).toBeNull();
  });

  it('얼굴 미감지 1분 이상 → IDLE (이미 idle이면 null)', () => {
    expect(decideFacePresenceAction(false, 'online', FACE_AWAY_MS)).toBe('IDLE');
    expect(decideFacePresenceAction(false, 'idle', FACE_AWAY_MS + 5000)).toBeNull();
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test src/features/camera/lib/face-presence`
Expected: FAIL — 모듈 미존재.

- [ ] **Step 3: 구현** — `apps/web/src/features/camera/lib/face-presence.ts`:

```ts
// 얼굴 presence 결정 — 순수 로직(시간/스토어 비의존). useFacePresence가 사용.

/** 얼굴 연속 미감지가 이 시간 지속되면 자리 비움(IDLE)으로 전환. */
export const FACE_AWAY_MS = 60_000;

/**
 * @param facePresent true=얼굴 감지, false=미감지, null=검출 비활성(카메라 OFF/토글 OFF)
 * @param currentStatus 'online'|'idle'|'dnd'|'invisible'
 * @param awayElapsedMs 미감지 지속 시간(ms) — facePresent=false일 때만 의미
 * @returns 적용할 상태 변경, 없으면 null
 */
export function decideFacePresenceAction(
  facePresent: boolean | null,
  currentStatus: string,
  awayElapsedMs: number,
): 'ONLINE' | 'IDLE' | null {
  // 수동 설정(DND/invisible)은 절대 자동 전환하지 않음.
  if (currentStatus === 'dnd' || currentStatus === 'invisible') return null;
  // 검출 비활성 → 얼굴 구동 안 함(활동 기반 auto-idle에 위임).
  if (facePresent === null) return null;
  if (facePresent) return currentStatus === 'online' ? null : 'ONLINE';
  // 미감지: 1분 지속 시에만 IDLE.
  return awayElapsedMs >= FACE_AWAY_MS && currentStatus !== 'idle' ? 'IDLE' : null;
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test src/features/camera/lib/face-presence` → PASS (5).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/camera/lib/face-presence.ts apps/web/src/features/camera/lib/face-presence.test.ts
git commit -m "feat(presence): 얼굴 presence 결정 순수 함수 (TDD)

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```
(commitlint: subject 대문자 라틴 시작 금지 → 한글 subject. `--no-verify`/`git reset --hard` 금지.)

---

## Task 2: 스토어 facePresent + 리포터 훅 + 컴포넌트 배선

**Files:**
- Modify: `apps/web/src/features/camera/store.ts`
- Create: `apps/web/src/features/camera/hooks/useReportFacePresence.ts`
- Modify: `apps/web/src/features/camera/components/CameraPiP.tsx`
- Modify: `apps/web/src/features/video/components/VideoRoom.tsx`

- [ ] **Step 1: 스토어에 facePresent 추가** — `store.ts`

인터페이스 `CameraStore`에 추가(예: `viewerIsManager` 아래):
```ts
  /** 본인 카메라 얼굴 검출 상태. true=감지, false=미감지, null=검출 비활성(카메라/토글 OFF). presence 자동 구동 신호. */
  facePresent: boolean | null;
  setFacePresent: (v: boolean | null) => void;
```
초기값(`create` 객체에 `viewerIsManager: false` 아래):
```ts
  facePresent: null,
```
setter(다른 setter들 옆):
```ts
  setFacePresent: (facePresent) => set({ facePresent }),
```

- [ ] **Step 2: 리포터 훅** — `apps/web/src/features/camera/hooks/useReportFacePresence.ts`:

```ts
'use client';

import { useEffect } from 'react';
import { useCameraStore } from '../store';
import type { FaceOverlayStatus } from '../lib/face-detect-lib';

/**
 * useFaceOverlay 상태(detected/absent/loading)를 카메라 스토어 facePresent로 반영.
 * detected→true, absent→false, loading→null. 언마운트 시 null로 리셋(presence 구동 해제).
 * CameraPiP·VideoRoom PiPView가 useFaceOverlay 옆에서 호출.
 */
export function useReportFacePresence(status: FaceOverlayStatus): void {
  const setFacePresent = useCameraStore((s) => s.setFacePresent);
  useEffect(() => {
    setFacePresent(status === 'detected' ? true : status === 'absent' ? false : null);
  }, [status, setFacePresent]);
  useEffect(() => () => setFacePresent(null), [setFacePresent]);
}
```

- [ ] **Step 3: CameraPiP 배선** — `CameraPiP.tsx`

상단 import 추가:
```ts
import { useReportFacePresence } from '../hooks/useReportFacePresence';
```
`const faceState = useFaceOverlay(camVideoEl, overlayEnabled);`(현 51줄) 바로 아래에 추가:
```ts
  useReportFacePresence(faceState.status);
```

- [ ] **Step 4: VideoRoom PiPView 배선** — `VideoRoom.tsx`

상단 import 추가(기존 `useFaceOverlay` import 옆):
```ts
import { useReportFacePresence } from '@/features/camera/hooks/useReportFacePresence';
```
`const faceState = useFaceOverlay(camVideoEl, faceOverlayEnabled);`(현 1394줄) 바로 아래에 추가:
```ts
  useReportFacePresence(faceState.status);
```

- [ ] **Step 5: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/camera/store.ts src/features/camera/hooks/useReportFacePresence.ts src/features/camera/components/CameraPiP.tsx src/features/video/components/VideoRoom.tsx`
Expected: exit 0, lint 0.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/features/camera/store.ts apps/web/src/features/camera/hooks/useReportFacePresence.ts apps/web/src/features/camera/components/CameraPiP.tsx apps/web/src/features/video/components/VideoRoom.tsx
git commit -m "feat(presence): 카메라 스토어 facePresent + 리포터 훅 배선(채팅·강의 PiP)

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 3: useAutoIdle paused 옵션 (TDD)

**Files:**
- Modify: `apps/web/src/hooks/useAutoIdle.ts`
- Test: `apps/web/src/hooks/useAutoIdle.test.ts`

얼굴 구동 중 활동 기반 전환을 멈추기 위한 `paused` 옵션 추가.

- [ ] **Step 1: 실패 테스트 추가** — `useAutoIdle.test.ts` 끝에 추가

먼저 기존 테스트 구조 확인: `head -30 apps/web/src/hooks/useAutoIdle.test.ts` (vi.useFakeTimers + renderHook 패턴 파악). 그 패턴에 맞춰 paused 테스트 추가:

```ts
describe('useAutoIdle paused', () => {
  it('paused=true면 5분 무활동이어도 onIdle 미호출', () => {
    vi.useFakeTimers();
    const onIdle = vi.fn();
    const onActive = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'online', onIdle, onActive, paused: true }));
    act(() => { vi.advanceTimersByTime(6 * 60 * 1000); });
    expect(onIdle).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('paused=true면 idle 상태에서 활동해도 onActive 미호출', () => {
    vi.useFakeTimers();
    const onIdle = vi.fn();
    const onActive = vi.fn();
    renderHook(() => useAutoIdle({ currentStatus: 'idle', onIdle, onActive, paused: true }));
    act(() => { window.dispatchEvent(new Event('mousemove')); vi.advanceTimersByTime(2000); });
    expect(onActive).not.toHaveBeenCalled();
    vi.useRealTimers();
  });
});
```
(상단 import에 `renderHook`, `act`가 없으면 기존 테스트의 import 방식에 맞춰 추가 — `@testing-library/react`의 `renderHook`/`act`. 기존 파일이 이미 사용 중이면 그대로.)

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test src/hooks/useAutoIdle`
Expected: FAIL — `paused`가 무시되어 onIdle/onActive가 호출됨.

- [ ] **Step 3: 구현** — `useAutoIdle.ts`

옵션 인터페이스에 추가:
```ts
interface UseAutoIdleOptions {
  currentStatus: string;
  onIdle: () => void;
  onActive: () => void;
  /** true면 활동 추적/전환을 정지(얼굴 presence 구동이 우선할 때). */
  paused?: boolean;
}
```
시그니처 + ref:
```ts
export function useAutoIdle({ currentStatus, onIdle, onActive, paused = false }: UseAutoIdleOptions): void {
```
`statusRef` 옆에 추가:
```ts
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
```
`handleActivity` 안 `onActiveRef` 호출 가드 — 기존:
```ts
      if (statusRef.current === 'idle' && now - lastEmitAtRef.current >= THROTTLE_MS) {
```
를:
```ts
      if (!pausedRef.current && statusRef.current === 'idle' && now - lastEmitAtRef.current >= THROTTLE_MS) {
```
interval 콜백 맨 위에 추가(기존 `const status = statusRef.current;` 다음 줄):
```ts
      if (pausedRef.current) return;
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test src/hooks/useAutoIdle` → PASS (기존 + 신규).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/hooks/useAutoIdle.ts apps/web/src/hooks/useAutoIdle.test.ts
git commit -m "feat(presence): useAutoIdle에 paused 옵션 — 얼굴 구동 중 활동 전환 정지 (TDD)

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 4: useFacePresence 컨트롤러 훅

**Files:**
- Create: `apps/web/src/features/camera/hooks/useFacePresence.ts`

- [ ] **Step 1: 구현** — `apps/web/src/features/camera/hooks/useFacePresence.ts`:

```ts
'use client';

import { useEffect, useRef } from 'react';
import { useCameraStore } from '../store';
import { decideFacePresenceAction, FACE_AWAY_MS } from '../lib/face-presence';

/**
 * 카메라 스토어 facePresent를 presence 상태 변경으로 매핑.
 * - true → 즉시 ONLINE (필요 시)
 * - false → 1분(FACE_AWAY_MS) 지속 시 IDLE
 * - null → 무동작(활동 기반 auto-idle에 위임)
 * DND/invisible은 decideFacePresenceAction에서 차단.
 * @param currentStatus 현재 본인 상태(lowercase)
 * @param onAction 상태 적용 콜백(AppShell이 user-status-change dispatch + PATCH)
 */
export function useFacePresence(currentStatus: string, onAction: (next: 'ONLINE' | 'IDLE') => void): void {
  const facePresent = useCameraStore((s) => s.facePresent);
  const statusRef = useRef(currentStatus);
  statusRef.current = currentStatus;
  const onActionRef = useRef(onAction);
  onActionRef.current = onAction;
  const awaySinceRef = useRef<number | null>(null);

  useEffect(() => {
    if (facePresent === null) {
      awaySinceRef.current = null;
      return;
    }
    if (facePresent === true) {
      awaySinceRef.current = null;
      const action = decideFacePresenceAction(true, statusRef.current, 0);
      if (action) onActionRef.current(action);
      return;
    }
    // facePresent === false → 미감지 지속 타이머
    if (awaySinceRef.current === null) awaySinceRef.current = Date.now();
    const remaining = Math.max(0, FACE_AWAY_MS - (Date.now() - awaySinceRef.current));
    const timer = setTimeout(() => {
      const elapsed = Date.now() - (awaySinceRef.current ?? Date.now());
      const action = decideFacePresenceAction(false, statusRef.current, elapsed);
      if (action) onActionRef.current(action);
    }, remaining);
    return () => clearTimeout(timer);
  }, [facePresent]);
}
```

- [ ] **Step 2: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/camera/hooks/useFacePresence.ts`
Expected: exit 0, lint 0. (effect deps는 `[facePresent]`만 — statusRef/onActionRef는 ref라 의도적 제외. lint exhaustive-deps가 막으면 해당 줄에 `// eslint-disable-next-line react-hooks/exhaustive-deps`로 명시 — ref 패턴이 기존 코드에서도 쓰임.)

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/features/camera/hooks/useFacePresence.ts
git commit -m "feat(presence): useFacePresence 컨트롤러 — facePresent를 온라인/자리비움으로(1분 타이머)

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 5: AppShell 배선 (applyAutoStatus 추출 + useFacePresence + paused)

**Files:**
- Modify: `apps/web/src/components/layout/AppShell.tsx`

- [ ] **Step 1: import + facePresent 구독 추가**

상단 import 추가:
```ts
import { useFacePresence } from '@/features/camera/hooks/useFacePresence';
```
(`useCameraStore`는 AppShell:43에 이미 import됨.)

`const [currentUserStatus, setCurrentUserStatus] = useState<string>('online');`(현 162줄) 아래에 추가:
```ts
  const facePresent = useCameraStore((s) => s.facePresent);
```

- [ ] **Step 2: applyAutoStatus 추출 + useAutoIdle paused + useFacePresence**

현재 `useAutoIdle({ ... onIdle/onActive ... })` 블록(현 188-206줄)을 아래로 교체:

```ts
  // 자동 상태 변경 공통 경로: CustomEvent 전파 + 서버 영속. 활동(useAutoIdle)·얼굴(useFacePresence) 공용.
  const applyAutoStatus = useCallback((next: 'ONLINE' | 'IDLE') => {
    window.dispatchEvent(new CustomEvent('user-status-change', { detail: { status: next } }));
    fetch('/api/v1/users/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: next }),
    }).catch(() => {});
  }, []);

  // 카메라 ON + 얼굴 토글 ON(facePresent !== null)이면 얼굴이 presence를 구동 → 활동 기반 정지.
  useAutoIdle({
    currentStatus: currentUserStatus,
    paused: facePresent !== null,
    onIdle: () => applyAutoStatus('IDLE'),
    onActive: () => applyAutoStatus('ONLINE'),
  });

  useFacePresence(currentUserStatus, applyAutoStatus);
```

`useCallback`이 AppShell의 React import에 없으면 추가(`import { useState, useEffect, useRef, useCallback } from 'react';` 형태 — 기존 import 구문에 `useCallback` 합치기).

- [ ] **Step 3: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/components/layout/AppShell.tsx`
Expected: exit 0, lint 0.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(presence): AppShell에 얼굴 presence 배선 — 카메라 ON 시 얼굴 구동, OFF 시 활동 기반

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 6: 전체 검증

**Files:** 없음(검증 전용).

- [ ] **Step 1: 전체 verify**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test src/features/camera src/hooks/useAutoIdle && pnpm --filter @campfire/web lint`
Expected: typecheck 0, 신규/기존 테스트 통과(face-presence 5 + useAutoIdle paused 포함), lint 0.

- [ ] **Step 2: 런타임 검증 (로컬 카메라, chrome-devtools 또는 본인 브라우저)**

로컬 dev(로컬 스택 + `.env`)에서:
1. 로그인 → 클래스 채팅 → 카메라 ON. 얼굴 비추면 사이드바 본인 상태가 **온라인**(초록).
2. 얼굴 가리고 **1분** 경과 → 상태 **자리 비움**(노랑/주황)으로 자동 전환. 다시 비추면 **즉시 온라인**.
3. 수동으로 **방해금지(DND)** 설정 → 얼굴 감지/미감지와 무관하게 **DND 유지**(자동 전환 안 함).
4. 카메라 OFF → 얼굴 구동 정지, 기존 5분 무활동 auto-idle로 복귀.
5. '내 화면 얼굴 표시' 토글 OFF → presence 자동 구동 안 함(활동 기반 유지).

---

## 자체 점검 결과

- **Spec 커버리지**: 신호(facePresent, T2)·결정 순수함수(T1)·1분 타이머 컨트롤러(T4)·auto-idle paused 충돌방지(T3)·AppShell lane 우선순위(T5)·토글 연동(facePresent null 게이트, T2/T1)·DND/invisible 차단(T1)·기존 전파 재사용(T5) — 전 항목 매핑.
- **타입 일관성**: `facePresent: boolean | null`(store T2) ↔ `useFacePresence`/`decideFacePresenceAction` 소비(T1/T4) 일치. `FaceOverlayStatus`(face-detect-lib, #39) → `useReportFacePresence`(T2) 입력. `applyAutoStatus(next: 'ONLINE'|'IDLE')` 시그니처 T5 정의 ↔ useAutoIdle 콜백·useFacePresence onAction(T4) 일치. `FACE_AWAY_MS` T1 정의 ↔ T4 사용.
- **Review Gate**: 신규 라우트/DB/소켓 이벤트 없음, auth/livekit·migration 미변경 → 아님.
- **빌드 그린 순서**: T1(순수)→T2(store+리포터, #39 타입 import)→T3(useAutoIdle)→T4(컨트롤러, T1 import)→T5(AppShell, T3·T4 배선). 각 Task 종료 시 import 대상 존재.
- **알려진 전제**: `facePresent`는 활성 카메라 PiP가 마운트된 동안만 갱신. 채팅·강의 둘 다 동일 리포터 사용 — 동시 활성은 없음(한 번에 한 카메라 뷰).
