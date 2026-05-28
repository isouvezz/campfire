# 카메라 상태 컨텍스트 이어가기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 카메라 on/off 상태를 채팅 PiP·강의·화상채널 전환 시 이어가되, Windows/Mac 모두 장치 점유 경합으로 에러가 표면화되지 않게 한다.

**Architecture:** 전역 `useCameraStore.userEnabled`를 단일 진실원으로 삼아 — 룸(강의·화상채널 공용 `RoomCameraSync`)이 입장 시 intent를 읽어 핸드오프 지연 후 카메라 자동 송출(실패 시 재시도/graceful), 룸 토글이 intent를 기록. 채팅 PiP는 이미 intent를 사용하므로 무변경.

**Tech Stack:** React, LiveKit(`@livekit/components-react`), zustand, vitest.

**Spec:** `docs/superpowers/specs/2026-05-28-camera-intent-persistence-design.md`

---

## 파일 구조

- **Create** `apps/web/src/features/camera/camera-enable.ts` — 순수 헬퍼 `shouldRetryCameraError`, `isPermissionError`.
- **Create** `apps/web/src/features/camera/camera-enable.test.ts` — 단위테스트.
- **Modify** `apps/web/src/features/camera/components/RoomCameraSync.tsx` — 입장 시 intent 읽어 핸드오프·재시도·graceful 자동 송출.
- **Modify** `apps/web/src/features/video/components/VideoRoom.tsx` — `handleToggleCam`이 `setUserEnabled` 기록.
- **Modify** `apps/web/src/features/voice/components/VoiceControlBar.tsx` — `handleToggleCam`이 `setUserEnabled` 기록.

`RoomCameraSync`는 강의(`VideoRoom`)·화상채널(`VoiceRoom`) 양쪽에서 마운트되므로 입장 자동 송출은 한 곳 수정으로 둘 다 커버.

---

## Task 1: 카메라 에러 분류 순수 헬퍼 (TDD)

**Files:**
- Create: `apps/web/src/features/camera/camera-enable.ts`
- Test: `apps/web/src/features/camera/camera-enable.test.ts`

- [ ] **Step 1: 실패 테스트 작성** (`camera-enable.test.ts`)

```ts
import { describe, it, expect } from 'vitest';
import { shouldRetryCameraError, isPermissionError } from './camera-enable';

function domErr(name: string): DOMException {
  return new DOMException('x', name);
}

describe('isPermissionError', () => {
  it('NotAllowedError/SecurityError는 권한 에러', () => {
    expect(isPermissionError(domErr('NotAllowedError'))).toBe(true);
    expect(isPermissionError(domErr('SecurityError'))).toBe(true);
  });
  it('그 외/비-에러는 false', () => {
    expect(isPermissionError(domErr('NotReadableError'))).toBe(false);
    expect(isPermissionError(new Error('x'))).toBe(false);
    expect(isPermissionError(null)).toBe(false);
  });
});

describe('shouldRetryCameraError', () => {
  it('NotReadableError/AbortError는 재시도 대상(장치 일시 점유)', () => {
    expect(shouldRetryCameraError(domErr('NotReadableError'))).toBe(true);
    expect(shouldRetryCameraError(domErr('AbortError'))).toBe(true);
  });
  it('권한 에러/일반 에러는 재시도 안 함', () => {
    expect(shouldRetryCameraError(domErr('NotAllowedError'))).toBe(false);
    expect(shouldRetryCameraError(new Error('x'))).toBe(false);
    expect(shouldRetryCameraError(undefined)).toBe(false);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test camera-enable`
Expected: FAIL (모듈 없음).

- [ ] **Step 3: 구현** (`camera-enable.ts`)

```ts
function errName(err: unknown): string | null {
  if (err && typeof err === 'object' && 'name' in err && typeof (err as { name: unknown }).name === 'string') {
    return (err as { name: string }).name;
  }
  return null;
}

/** 권한 거부 계열 — 다시 시도해도 무의미. */
export function isPermissionError(err: unknown): boolean {
  const name = errName(err);
  return name === 'NotAllowedError' || name === 'SecurityError';
}

/** 장치 일시 점유 계열 — 핸드오프 경합이므로 잠시 후 1회 재시도 가치 있음. */
export function shouldRetryCameraError(err: unknown): boolean {
  const name = errName(err);
  return name === 'NotReadableError' || name === 'AbortError';
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test camera-enable`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/camera/camera-enable.ts apps/web/src/features/camera/camera-enable.test.ts
git commit -m "feat(camera): 카메라 에러 분류 헬퍼(재시도/권한) 추가"
```

---

## Task 2: RoomCameraSync — 입장 시 intent로 자동 송출 (핸드오프·재시도 안전)

**Files:**
- Modify: `apps/web/src/features/camera/components/RoomCameraSync.tsx`

- [ ] **Step 1: import + 상수 추가**

파일 상단 import에 추가:
```ts
import { shouldRetryCameraError, isPermissionError } from '../camera-enable';
```
(기존 `useEffect`, `useLocalParticipant`, `Track`, `useCameraStore` import 유지.)

- [ ] **Step 2: 입장 자동 송출 effect 추가**

`camera-enable-request` effect 아래(captureStream sync effect 위)에 새 effect 추가. 마운트 시 `userEnabled`가 true면 핸드오프 지연 후 `setCameraEnabled(true)`, 실패 시 분기:

```tsx
  // 입장 시 전역 카메라 intent가 ON이면 자동 송출 — 컨텍스트 이어가기.
  // 채팅 raw 스트림이 막 해제된 직후라 OS 장치 점유 경합(특히 Windows)을 피하려 지연 후 시도하고,
  // 일시 점유(NotReadableError 등)는 1회 재시도, 권한 거부는 intent OFF, 그 외는 조용히 포기(uncaught 에러 0).
  useEffect(() => {
    if (!useCameraStore.getState().userEnabled) return;
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const HANDOFF_DELAY_MS = 300;
    const RETRY_DELAY_MS = 400;

    const tryEnable = async (isRetry: boolean) => {
      if (cancelled) return;
      try {
        await localParticipant.setCameraEnabled(true);
      } catch (err) {
        if (cancelled) return;
        if (isPermissionError(err)) {
          useCameraStore.getState().setUserEnabled(false); // 권한 없으면 이어가기 의미 없음
          return;
        }
        if (!isRetry && shouldRetryCameraError(err)) {
          const t = setTimeout(() => { void tryEnable(true); }, RETRY_DELAY_MS);
          timers.push(t);
          return;
        }
        console.error('[RoomCameraSync] 입장 자동 송출 실패(무시, intent 유지):', err);
        // 일시 경합 등 — userEnabled는 ON 유지(다음 컨텍스트에서 재시도)
      }
    };

    const t0 = setTimeout(() => { void tryEnable(false); }, HANDOFF_DELAY_MS);
    timers.push(t0);
    return () => { cancelled = true; timers.forEach(clearTimeout); };
  }, [localParticipant]);
```

(주의: `userEnabled`는 `getState()`로 마운트 시점 값만 읽는다 — 룸 안에서의 변경은 토글이 처리하므로 이 effect는 재구독하지 않음. deps는 `[localParticipant]`.)

- [ ] **Step 3: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/camera/components/RoomCameraSync.tsx`
Expected: exit 0, lint 출력 없음.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/features/camera/components/RoomCameraSync.tsx
git commit -m "feat(camera): 룸 입장 시 카메라 intent ON이면 자동 송출(핸드오프·재시도 안전)"
```

---

## Task 3: 룸 카메라 토글이 intent 기록

**Files:**
- Modify: `apps/web/src/features/video/components/VideoRoom.tsx`
- Modify: `apps/web/src/features/voice/components/VoiceControlBar.tsx`

- [ ] **Step 1: VideoRoom — import + handleToggleCam 수정**

`VideoRoom.tsx` 상단 import에 추가(없으면):
```ts
import { useCameraStore } from '@/features/camera/store';
```
`handleToggleCam`을 교체 — 성공 시 intent 기록:
```tsx
  async function handleToggleCam() {
    const next = !isCamOn;
    try {
      await localParticipant.setCameraEnabled(next);
      useCameraStore.getState().setUserEnabled(next);
    } catch (err) {
      console.error('toggle cam failed:', err);
      toast('카메라를 변경할 수 없습니다', 'error');
    }
  }
```

- [ ] **Step 2: VoiceControlBar — import + handleToggleCam 수정**

`VoiceControlBar.tsx` 상단 import에 추가:
```ts
import { useCameraStore } from '@/features/camera/store';
```
`handleToggleCam`을 교체:
```tsx
  async function handleToggleCam() {
    const next = !isCamOn;
    try {
      await localParticipant.setCameraEnabled(next);
      useCameraStore.getState().setUserEnabled(next);
    } catch {
      toast('카메라 전환에 실패했습니다. 장치 권한을 확인하세요.', 'error');
    }
  }
```

- [ ] **Step 3: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/video/components/VideoRoom.tsx src/features/voice/components/VoiceControlBar.tsx`
Expected: exit 0, lint 출력 없음.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/features/video/components/VideoRoom.tsx apps/web/src/features/voice/components/VoiceControlBar.tsx
git commit -m "feat(camera): 강의·화상채널 카메라 토글이 전역 intent 기록"
```

---

## Task 4: 전체 검증

**Files:** 없음.

- [ ] **Step 1: verify**

Run: `pnpm --filter @campfire/web test camera-enable && pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 테스트 통과, typecheck 0, lint 0 errors.

- [ ] **Step 2: 런타임 검증 (배포 후, chrome-devtools · macOS)**

1. 채팅 PiP 카메라 ON(기본) → 강의 입장 → 카메라 자동 송출(본인 타일 영상 ON), 콘솔 에러 0.
2. 강의에서 카메라 끔 → 채팅 복귀 → PiP OFF로 이어짐.
3. 채팅에서 카메라 끔 → 강의 입장 → OFF로 시작(자동 송출 안 함).
4. 강의 → 화상채널(또는 반대) 전환 시 카메라 상태 유지.
5. 전환·재시도 과정에서 콘솔/런타임 에러 미발생.
- **Windows 장치 경합**은 코드(300ms 핸드오프 + NotReadableError 1회 재시도 + 전 구간 try/catch)로 보장 — 가능 시 Windows 수동 확인 권고.

---

## 자체 점검 결과

- **Spec 커버리지**: A(룸 입장 intent 자동 송출)=Task2, B(룸 토글 intent 기록)=Task3, D(에러 분류 순수 함수)=Task1, C(채팅 무변경)=변경 없음. 핸드오프·재시도·권한·uncaught-0 = Task1+Task2. 전 항목 매핑.
- **타입 일관성**: `shouldRetryCameraError`/`isPermissionError`(Task1) ↔ Task2 사용 일치. `useCameraStore.getState().setUserEnabled`(Task2/3) ↔ store API(`setUserEnabled(enabled)`) 일치. `isCamOn`/`localParticipant`/`toast`는 두 토글 컴포넌트에 기존재.
- **Placeholder**: 없음.
- **Windows/Mac 안정성**: 지연+재시도+catch로 장치 경합 graceful, intent는 일시 실패 시 유지·권한 실패 시만 OFF.
