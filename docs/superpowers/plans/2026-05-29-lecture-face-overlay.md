# 강의 전체화면 얼굴 오버레이 + presence Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 강의 전체화면(FullRoomBody)의 본인 카메라 타일에도 얼굴 오버레이(포커스=박스+필, 그리드·조감·strip=점)와 얼굴 기반 presence를 적용한다.

**Architecture:** FullRoomBody에서 카메라 스토어 `captureStream`에 바인딩한 **오프스크린 video**로 `useFaceOverlay`를 1회 실행(단일 검출기) + `useReportFacePresence`로 presence 구동. 결과(faceState)를 React Context로 내려 본인 카메라 타일 3경로(그리드/조감, 포커스 큰 타일, 포커스 사이드 strip)가 기존 `FaceOverlay`를 variant로 렌더. 검출/오버레이/presence 로직은 #39·#42 자산 재사용.

**Tech Stack:** Next.js 14, React, TypeScript(strict, `noPropertyAccessFromIndexSignature`), zustand, LiveKit components, vitest + @testing-library/react.

**Spec:** `docs/superpowers/specs/2026-05-29-lecture-face-overlay-design.md`

---

## 파일 구조

- **Create**
  - `apps/web/src/features/camera/face-overlay-context.ts` — `LocalFaceContext`.
  - `apps/web/src/features/camera/hooks/useLocalFaceDetection.ts` — 오프스크린 검출 + presence 리포트.
- **Modify**
  - `apps/web/src/features/camera/components/FaceOverlay.tsx` (+ `FaceOverlay.test.tsx`) — `variant: 'full' | 'dot'`.
  - `apps/web/src/features/video/components/VideoRoom.tsx` — FullRoomBody Provider + `ParticipantTileWithBadge` faceVariant 렌더; focusedArea='full'/grid='dot'.
  - `apps/web/src/features/video/components/FocusedAside.tsx` — 본인 타일 FaceOverlay(dot).

순수 렌더(T1)는 TDD. 컨텍스트/오프스크린 훅/배선은 완전 코드 + typecheck/lint, 런타임은 로컬 카메라.

---

## Task 1: FaceOverlay variant ('full' | 'dot') (TDD)

**Files:**
- Modify: `apps/web/src/features/camera/components/FaceOverlay.tsx`
- Test: `apps/web/src/features/camera/components/FaceOverlay.test.tsx`

`dot` variant는 우상단 펄스 점만(박스·필·텍스트 없음). `full`은 현행(기본값).

- [ ] **Step 1: 실패하는 테스트 작성** — `apps/web/src/features/camera/components/FaceOverlay.test.tsx`:

```tsx
// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { FaceOverlay } from './FaceOverlay';
import type { FaceOverlayState } from '../lib/face-detect-lib';

afterEach(cleanup);

const detected: FaceOverlayState = { status: 'detected', face: { score: 0.9, box: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 } }, misses: 0 };
const absent: FaceOverlayState = { status: 'absent', face: null, misses: 3 };

describe('FaceOverlay variant', () => {
  it('full(기본): 감지 시 박스 + "온라인" 텍스트', () => {
    const { container } = render(<FaceOverlay state={detected} />);
    expect(screen.getByText(/온라인/)).toBeTruthy();
    expect(container.querySelector('.border-emerald-400\\/80')).toBeTruthy();
  });

  it('dot: 텍스트·박스 없이 펄스 점만', () => {
    const { container } = render(<FaceOverlay state={detected} variant="dot" />);
    expect(screen.queryByText(/온라인/)).toBeNull();
    expect(container.querySelector('.border-emerald-400\\/80')).toBeNull();
    expect(container.querySelector('.animate-ping')).toBeTruthy();
  });

  it('dot + absent: 빨강 점(텍스트 없음)', () => {
    const { container } = render(<FaceOverlay state={absent} variant="dot" />);
    expect(screen.queryByText(/자리 비움/)).toBeNull();
    expect(container.querySelector('.bg-red-500')).toBeTruthy();
  });

  it('loading: 아무것도 안 그림 (variant 무관)', () => {
    const { container } = render(<FaceOverlay state={{ status: 'loading', face: null, misses: 0 }} variant="dot" />);
    expect(container.firstChild).toBeNull();
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test src/features/camera/components/FaceOverlay`
Expected: FAIL — `variant` 미지원이라 dot 케이스에서 텍스트/박스가 그대로 나옴.

- [ ] **Step 3: 구현** — `FaceOverlay.tsx` 전체 교체:

```tsx
'use client';

import { confidenceToPercent } from '../lib/face-detect-lib';
import type { FaceOverlayState } from '../lib/face-detect-lib';

/**
 * 비디오 위 얼굴 상태 오버레이. 부모는 relative여야 함.
 * - variant 'full'(기본): 우상단 "● 온라인 / ● 자리 비움" 다크 필 + 감지 시 초록 박스 + 박스 좌상단 % 태그
 * - variant 'dot': 우상단 펄스 점만(초록=온라인/빨강=자리비움), 박스·텍스트 없음 (그리드·조감·strip용)
 * - loading: 아무것도 안 그림
 */
export function FaceOverlay({ state, variant = 'full' }: { state: FaceOverlayState; variant?: 'full' | 'dot' }) {
  if (state.status === 'loading') return null;
  const face = state.status === 'detected' ? state.face : null;
  const dotColor = face ? 'bg-emerald-400' : 'bg-red-500';

  const pulseDot = (
    <span className="relative flex h-2 w-2">
      <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 [animation-duration:2s] ${dotColor}`} />
      <span className={`relative inline-flex h-2 w-2 rounded-full ${dotColor}`} />
    </span>
  );

  if (variant === 'dot') {
    return <span className="pointer-events-none absolute right-1 top-1">{pulseDot}</span>;
  }

  return (
    <>
      <div className="pointer-events-none absolute right-1.5 top-1.5 flex items-center gap-1.5 rounded-full bg-zinc-900/85 px-2.5 py-1 text-[11px] font-semibold text-white">
        {pulseDot}
        {face ? '온라인' : '자리 비움'}
      </div>
      {face && (
        <div
          className="pointer-events-none absolute rounded-sm border-2 border-emerald-400/80"
          style={{
            left: `${face.box.x * 100}%`,
            top: `${face.box.y * 100}%`,
            width: `${face.box.w * 100}%`,
            height: `${face.box.h * 100}%`,
          }}
        >
          <span className="absolute left-0 top-0 -translate-y-full rounded-t bg-emerald-500/90 px-1 text-[10px] font-medium leading-tight text-white">
            {confidenceToPercent(face.score)}%
          </span>
        </div>
      )}
    </>
  );
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test src/features/camera/components/FaceOverlay`
Expected: PASS (4). (기존 PiP·강의 PiP는 variant 미지정=full이라 동작 동일.)

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/camera/components/FaceOverlay.tsx apps/web/src/features/camera/components/FaceOverlay.test.tsx
git commit -m "feat(presence): FaceOverlay variant 'dot' 추가(점만) — full은 기존 동작 (TDD)

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```
(commitlint: subject 대문자 라틴 시작 금지 → 한글. `--no-verify`/`git reset --hard` 금지.)

---

## Task 2: LocalFaceContext + useLocalFaceDetection (오프스크린 단일 검출)

**Files:**
- Create: `apps/web/src/features/camera/face-overlay-context.ts`
- Create: `apps/web/src/features/camera/hooks/useLocalFaceDetection.ts`

- [ ] **Step 1: 컨텍스트** — `apps/web/src/features/camera/face-overlay-context.ts`:

```ts
'use client';

import { createContext } from 'react';
import type { FaceOverlayState } from './lib/face-detect-lib';

/** FullRoomBody가 본인 얼굴 검출 상태를 자식 타일들에 공유. null이면 미제공(오버레이 안 그림). */
export const LocalFaceContext = createContext<FaceOverlayState | null>(null);
```

- [ ] **Step 2: 오프스크린 검출 훅** — `apps/web/src/features/camera/hooks/useLocalFaceDetection.ts`:

```ts
'use client';

import { useEffect, useRef, useState } from 'react';
import { useCameraStore } from '../store';
import { useFaceOverlay } from './useFaceOverlay';
import { useReportFacePresence } from './useReportFacePresence';
import { getMediaSettings } from '@/lib/media-settings';
import type { FaceOverlayState } from '../lib/face-detect-lib';

/**
 * 본인 카메라(captureStream)에 바인딩한 오프스크린 video로 얼굴 검출 1회 실행 → 상태 반환 + presence 리포트.
 * 화면 타일 위치/개수와 무관하게 검출기를 단일화(중복 방지). FullRoomBody에서 호출.
 * '얼굴 표시' 토글 OFF 또는 카메라 OFF면 검출 안 함(loading).
 */
export function useLocalFaceDetection(): FaceOverlayState {
  const captureStream = useCameraStore((s) => s.captureStream);
  const [overlayEnabled] = useState(() => getMediaSettings().faceOverlayEnabled !== false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  if (videoRef.current === null && typeof document !== 'undefined') {
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    videoRef.current = v;
  }

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.srcObject = captureStream;
    if (captureStream) void v.play().catch(() => {});
    return () => {
      v.pause();
      v.srcObject = null;
    };
  }, [captureStream]);

  const faceState = useFaceOverlay(videoRef.current, overlayEnabled && !!captureStream);
  useReportFacePresence(faceState.status);
  return faceState;
}
```

- [ ] **Step 3: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/camera/face-overlay-context.ts src/features/camera/hooks/useLocalFaceDetection.ts`
Expected: exit 0, lint 0.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/features/camera/face-overlay-context.ts apps/web/src/features/camera/hooks/useLocalFaceDetection.ts
git commit -m "feat(presence): 오프스크린 단일 얼굴 검출 훅 + LocalFaceContext

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 3: VideoRoom 배선 (FullRoomBody Provider + 본인 타일 오버레이)

**Files:**
- Modify: `apps/web/src/features/video/components/VideoRoom.tsx`

- [ ] **Step 1: import 추가**

`VideoRoom.tsx` 상단 import에 추가:
```ts
import { useContext } from 'react';
import { useLocalFaceDetection } from '@/features/camera/hooks/useLocalFaceDetection';
import { LocalFaceContext } from '@/features/camera/face-overlay-context';
```
(`react`에서 `useContext`가 기존 import에 없으면 합치기. `FaceOverlay`는 VideoRoom에 이미 import됨 — 없으면 `import { FaceOverlay } from '@/features/camera/components/FaceOverlay';` 추가.)

- [ ] **Step 2: ParticipantTileWithBadge에 faceVariant + 본인 카메라 오버레이**

`ParticipantTileWithBadge`의 props 타입(현 152-157)에 `faceVariant?: 'full' | 'dot';` 추가하고 구조분해(`compact, isPinned, onTogglePin` 옆)에 `faceVariant` 추가. 함수 본문 상단(`const tileRef = useRef...` 근처)에 추가:
```ts
  const localFace = useContext(LocalFaceContext);
```
카메라 타일 배지 블록(현 206-211)을 아래로 교체(FaceOverlay를 본인 카메라 타일에만 추가):
```tsx
        {isCameraTile && trackRef?.participant && (
          <>
            <HandRaisedBadge compact={compact} />
            <ParticipantStatusOverlay participant={trackRef.participant} compact={compact} />
            {trackRef.participant.isLocal && localFace && (
              <FaceOverlay state={localFace} variant={faceVariant ?? 'dot'} />
            )}
          </>
        )}
```

- [ ] **Step 3: focusedArea는 'full', grid는 'dot' 전달**

focusedArea 호출(현 638-642)에 `faceVariant="full"` 추가:
```tsx
        <ParticipantTileWithBadge
          trackRef={focused}
          faceVariant="full"
          isPinned={isPinnedTrack(pinned, focused)}
          onTogglePin={() => onTogglePin(focused.participant.identity, focused.source)}
        />
```
VideoParticipants 그리드 호출(현 1291-1296)에 `faceVariant="dot"` 추가:
```tsx
              <ParticipantTileWithBadge
                trackRef={tr}
                compact={birdsEye}
                faceVariant="dot"
                isPinned={pinned ? isPinnedTrack(pinned, tr) : false}
                onTogglePin={onTogglePin ? () => onTogglePin(tr.participant.identity, tr.source) : undefined}
              />
```

- [ ] **Step 4: FullRoomBody에서 검출 실행 + Provider로 감싸기**

`FullRoomBody` 함수 본문 상단(다른 hook들 옆, 예: `const [participantsOpen ...` 근처)에 추가:
```ts
  const localFace = useLocalFaceDetection();
```
FullRoomBody의 최상위 return(현 534 `<>` ~ 마지막 `</>`)을 `LocalFaceContext.Provider`로 교체 — 여는 `<>`를:
```tsx
  return (
    <LocalFaceContext.Provider value={localFace}>
```
로, 닫는 `</>`(해당 return의 마지막)를:
```tsx
    </LocalFaceContext.Provider>
  );
```
로 변경. (조기 return들은 타일이 없으므로 감쌀 필요 없음 — 최상위 정상 return만.)

- [ ] **Step 5: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/video/components/VideoRoom.tsx`
Expected: exit 0, lint 0.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/features/video/components/VideoRoom.tsx
git commit -m "feat(presence): 강의 전체화면 본인 카메라 타일에 얼굴 오버레이+검출 배선(포커스=full/그리드·조감=dot)

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 4: FocusedAside 본인 타일 오버레이(dot)

**Files:**
- Modify: `apps/web/src/features/video/components/FocusedAside.tsx`

포커스 레이아웃 사이드 strip의 본인 타일(작음)에 점만 표시.

- [ ] **Step 1: import + 본인 카메라 타일에 FaceOverlay(dot)**

`FocusedAside.tsx` 상단 import에 추가:
```ts
import { useContext } from 'react';
import { LocalFaceContext } from '@/features/camera/face-overlay-context';
import { FaceOverlay } from '@/features/camera/components/FaceOverlay';
```
(`react`에서 `useContext`가 기존 import에 없으면 합치기.)

`Tile` 컴포넌트(현 152) 본문 상단(`const camPub = ...` 위)에 추가:
```ts
  const localFace = useContext(LocalFaceContext);
```
카메라 ON 분기(현 173-178)의 래퍼 div에 `relative`를 추가하고 본인 타일이면 FaceOverlay(dot)를 자식으로:
```tsx
  if (cameraOn && camPub) {
    return (
      <div className="relative aspect-video shrink-0 overflow-hidden rounded-lg bg-zinc-900 [&_.lk-participant-metadata]:!text-[11px] [&_.lk-participant-name]:!text-[11px] [&_.lk-participant-tile]:!h-full [&_.lk-participant-tile]:!w-full [&_video]:!h-full [&_video]:!w-full [&_video]:!object-cover">
        <ParticipantTile trackRef={{ participant, publication: camPub, source: Track.Source.Camera }} />
        {participant.isLocal && localFace && <FaceOverlay state={localFace} variant="dot" />}
      </div>
    );
  }
```
(기존 className에 `relative`만 추가, 나머지 유지.)

- [ ] **Step 2: typecheck + lint**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web exec eslint src/features/video/components/FocusedAside.tsx`
Expected: exit 0, lint 0.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/features/video/components/FocusedAside.tsx
git commit -m "feat(presence): 포커스 사이드 strip 본인 타일에 얼굴 점(dot) 표시

Co-Authored-By: Claude Opus 4.7 (1M context) <noreply@anthropic.com>"
```

---

## Task 5: 전체 검증

**Files:** 없음(검증 전용).

- [ ] **Step 1: 전체 verify**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test src/features/camera && pnpm --filter @campfire/web lint && pnpm --filter @campfire/web build`
Expected: typecheck 0, 테스트 통과(FaceOverlay variant 포함), lint 0, build exit 0.

- [ ] **Step 2: 런타임 검증 (로컬/배포 카메라)**

강의 전체화면에서:
1. **포커스 레이아웃** — 본인이 큰 타일이면 초록 박스 + "온라인 N%"필. 사이드 strip의 본인 작은 타일엔 점.
2. **그리드 레이아웃** — 본인 타일에 점(초록).
3. **조감(7×7)** — 본인 타일에 점.
4. 얼굴 가리고 1분 → 점/필이 빨강 "자리 비움", 사이드바 본인 상태도 자리 비움. 다시 비추면 온라인.
5. '내 화면 얼굴 표시' 토글 OFF → 강의 오버레이·presence 구동 모두 사라짐.
6. 채팅 PiP·강의 최소화 PiP는 기존대로 full 표시(회귀 없음).

---

## 자체 점검 결과

- **Spec 커버리지**: 오프스크린 단일검출(T2)·presence 구동(T2 useReportFacePresence)·variant(T1)·포커스 full/그리드·조감 dot(T3)·strip dot(T4)·토글 게이트(T2 enabled)·컨텍스트 공유(T2/T3) — 전 항목 매핑.
- **타입 일관성**: `LocalFaceContext: FaceOverlayState | null`(T2) ↔ 소비처 `useContext`(T3/T4) 일치. `FaceOverlay({state, variant})`(T1) ↔ 호출(T3 'full'/'dot', T4 'dot') 일치. `ParticipantTileWithBadge`의 `faceVariant?`(T3) ↔ focusedArea='full'/grid='dot'(T3) 일치. `useLocalFaceDetection(): FaceOverlayState`(T2) ↔ FullRoomBody Provider value(T3) 일치.
- **Review Gate**: 영상 UI만, livekit 토큰/webhook·auth·migration·소켓/DB 미변경 → 아님.
- **빌드 그린 순서**: T1(FaceOverlay variant)→T2(컨텍스트+훅, FaceOverlay/useFaceOverlay import)→T3(VideoRoom, T1·T2 import)→T4(FocusedAside, T1·T2 import). 각 Task 종료 시 import 대상 존재.
- **충돌/회귀**: FullRoomBody/PiPView/CameraPiP 상호배타 → 단일 검출기·presence writer. PiP·CameraPiP는 variant 미지정=full이라 회귀 없음.
- **알려진 한계**: 박스 %-정렬은 타일 object-cover에서 근사(기존과 동일). overlayEnabled는 mount 시 1회 읽음(기존 패턴).
