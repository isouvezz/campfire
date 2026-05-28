# 얼굴인식 기반 자동 presence(온라인/자리 비움) 설계 스펙

> 작성일: 2026-05-28
> 상태: 브레인스토밍 합의 완료 (오너 spec 검토 대기)

## 목표

카메라를 켠 상태에서 **얼굴 인식 여부로 본인 presence를 자동 구동**한다.
- 얼굴 감지 → `온라인`(즉시)
- 얼굴 연속 미감지 1분 → `자리 비움(idle)`
- 카메라 OFF(또는 토글 OFF) → 기존 활동 기반 auto-idle로 복귀

강의를 보며 타이핑하지 않아도 얼굴이 보이면 온라인을 유지해, "5분 무입력 → 자동 자리비움" 오인을 해소한다.

## 합의된 결정 (브레인스토밍)

| 항목 | 결정 |
|---|---|
| 사용자 통제 | **기존 '내 화면 얼굴 표시' 토글(`faceOverlayEnabled`)에 연동**. OFF면 오버레이·presence 구동 모두 정지 |
| 자리비움 임계 | 얼굴 **연속 1분 미감지** → 자리 비움. 재감지 시 온라인 **즉시** |
| 재석 기준(카메라 ON) | **얼굴만**(엄격). 키보드/마우스 활동은 무시 |
| 수동 DND/invisible | **절대 자동 전환 안 함**(현 정책 유지) |

## 비목표 (Out of Scope)

- 새 presence 상태/소켓 이벤트/DB 컬럼 추가 — 기존 `online/idle/dnd/invisible` + `user:status:update` + `PATCH /users/me` 재사용.
- 타인의 presence를 얼굴로 구동(본인만).
- 캡쳐(10분) 기반 presence(너무 거침).
- 얼굴 임베딩/신원 저장(검출은 기존대로 클라이언트, 좌표/점수 외 저장 없음).

## 배경 (탐색 결과)

- **기존 auto-idle**(`apps/web/src/hooks/useAutoIdle.ts`): mouse/key/touch/scroll 활동 추적 → 5분 무활동 시 `onIdle`, 활동 재개 시 `onActive`. **DND/invisible은 자동 전환 제외**.
- **AppShell**(`apps/web/src/components/layout/AppShell.tsx:188-206`): `useAutoIdle`의 `onIdle/onActive`가 `user-status-change` CustomEvent dispatch + `PATCH /api/v1/users/me`로 상태 변경. `currentUserStatus` state로 현재 상태 추적, `setSelfStatus`로 캐시.
- **상태 전파**: `user-status-change` → AppShell(:149-156)이 `user:status:update` 소켓 emit → 사이드바/멤버패널/타인 broadcast.
- **얼굴인식**: `useFaceOverlay`(`apps/web/src/features/camera/hooks/useFaceOverlay.ts`)가 `FaceOverlayState.status`로 `detected/absent/loading` 계산. CameraPiP(채팅)·VideoRoom PiPView(강의)에서 본인 카메라에 대해 동작. 토글 OFF/미지원/로딩 시 `loading`(비활성).
- **카메라 스토어**(`apps/web/src/features/camera/store.ts`): `userEnabled`(토글), `captureStream`(채팅=localStream, 룸=LiveKit 본인 트랙).

## 설계

### 1. 신호: facePresent를 카메라 스토어에 노출
- 카메라 스토어에 `facePresent: boolean | null` + `setFacePresent` 추가.
  - `detected` → `true`, `absent` → `false`, `loading`(검출 비활성/준비전/토글OFF) → `null`.
- CameraPiP·VideoRoom PiPView가 `useFaceOverlay` 결과(`faceState.status`)를 effect로 스토어에 반영. **언마운트/카메라 OFF 시 `null`로 리셋**(presence 구동 해제).
- 핵심: `facePresent !== null`이 곧 "카메라 ON + 얼굴 토글 ON(검출 활성)" 게이트. 토글 OFF면 `useFaceOverlay`가 안 돌아 `facePresent`가 계속 `null` → presence 구동 자동 비활성(별도 토글 체크 불필요).

### 2. presence 결정 — 순수 함수 (TDD)
`apps/web/src/features/camera/lib/face-presence.ts`:
```
FACE_AWAY_MS = 60_000
decideFacePresenceAction(facePresent, currentStatus, awayElapsedMs): 'ONLINE' | 'IDLE' | null
```
규칙:
- `currentStatus`가 `dnd`/`invisible` → `null`(자동 전환 차단).
- `facePresent === null` → `null`(얼굴 구동 비활성 — 활동 기반 auto-idle에 위임).
- `facePresent === true` → `currentStatus !== 'online'`이면 `'ONLINE'`, 아니면 `null`.
- `facePresent === false` → `awayElapsedMs >= FACE_AWAY_MS && currentStatus !== 'idle'`이면 `'IDLE'`, 아니면 `null`.

### 3. presence 컨트롤러 훅 (AppShell)
`apps/web/src/features/camera/hooks/useFacePresence.ts`:
- 입력: 스토어 `facePresent`(subscribe), `currentStatusRef`(AppShell의 현재 상태), `onAction(next: 'ONLINE'|'IDLE')` 콜백.
- 동작:
  - `facePresent` 변경 시 즉시 평가. `true` → `decide`가 `'ONLINE'`이면 onAction, 그리고 away 타이머 해제. `null` → 타이머 해제, 무동작.
  - `false`로 바뀌면 **1분 타이머** 시작 → 만료 시 `decide(false, currentStatus, elapsed)` 평가해 여전히 `'IDLE'`이면 onAction. (그 사이 true/null로 바뀌면 타이머 취소.)
- `onAction`은 AppShell의 기존 경로 재사용: `user-status-change` dispatch + `PATCH /users/me`(IDLE/ONLINE).

### 4. auto-idle과 충돌 방지
- `useAutoIdle`에 `paused?: boolean` 옵션 추가 — `paused`면 활동 추적 콜백(onIdle/onActive)을 무효화.
- AppShell: `paused = facePresent !== null`(얼굴 구동 활성 시 활동 기반 정지). 카메라 OFF/토글 OFF → `facePresent === null` → auto-idle 재개.
- 결과 단일 결정 lane: DND/invisible(수동) > 얼굴 구동(카메라 ON) > 활동 기반(카메라 OFF).

### 5. 상태 전파/영속
기존과 동일 — `user-status-change` CustomEvent + `user:status:update` 소켓 + `PATCH /users/me`. 신규 채널 없음.

## 데이터 흐름
```
useFaceOverlay(detected/absent/loading)
  → CameraPiP/PiPView effect → store.setFacePresent(true/false/null)
  → useFacePresence(AppShell): facePresent 변화 + 1분 타이머
       → decideFacePresenceAction(...) → 'ONLINE'/'IDLE'/null
       → onAction → user-status-change dispatch + PATCH /users/me
       → AppShell이 user:status:update 소켓 emit → 타인 broadcast
useAutoIdle(paused = facePresent !== null)  // 얼굴 구동 중 정지
```

## 에러/엣지
- 1분 타이머 중 얼굴 재감지(`true`) → 타이머 취소 + 필요 시 ONLINE.
- 카메라 OFF 순간 → store `facePresent=null` → 타이머 정리, auto-idle 재개(현재 idle이면 활동 시 ONLINE 복귀).
- 수동 online/자리비움: 얼굴 구동이 auto lane을 다시 잡음(기존 auto-idle도 수동 idle을 활동 시 online으로 바꾸므로 일관). DND/invisible만 sticky.
- 얼굴 검출 미지원/로드 실패 → `facePresent` 계속 `null` → presence 영향 없음(활동 기반 유지).
- 중복 dispatch 방지: `decide`가 현재 상태와 같으면 `null` 반환(예: 이미 online이면 ONLINE 재발송 안 함).

## 테스트
- **순수 함수(TDD)** `decideFacePresenceAction`: dnd/invisible 차단·null 위임·true→ONLINE(현재 online이면 null)·false<1분 null·false≥1분 IDLE(현재 idle이면 null).
- **useAutoIdle paused**: paused=true면 onIdle/onActive 미호출(기존 테스트 있으면 보강).
- **훅/AppShell 배선**: typecheck/lint + 런타임(로컬 카메라로 온라인↔자리비움 전환, DND 유지, 카메라 OFF 복귀).

## Review Gate
신규 라우트/DB/소켓 이벤트 없음(기존 presence 파이프 재사용), auth/livekit 코어·migration 미변경 → **Review Gate 아님**.

## 파일 구조 요약
- **Create**
  - `apps/web/src/features/camera/lib/face-presence.ts` (+ `face-presence.test.ts`) — `decideFacePresenceAction`, `FACE_AWAY_MS`.
  - `apps/web/src/features/camera/hooks/useFacePresence.ts` — facePresent→status 컨트롤러(1분 타이머).
- **Modify**
  - `apps/web/src/features/camera/store.ts` — `facePresent` + `setFacePresent`.
  - `apps/web/src/features/camera/components/CameraPiP.tsx` — faceState.status → store 반영(+언마운트 null).
  - `apps/web/src/features/video/components/VideoRoom.tsx` (PiPView) — 동일 반영.
  - `apps/web/src/hooks/useAutoIdle.ts` — `paused?: boolean` 옵션.
  - `apps/web/src/components/layout/AppShell.tsx` — `useFacePresence` 배선 + `useAutoIdle({ paused: facePresent !== null, ... })`.
