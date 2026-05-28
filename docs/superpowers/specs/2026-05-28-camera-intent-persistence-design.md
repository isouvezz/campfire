# 카메라 상태 컨텍스트 이어가기 설계

> 작성: 2026-05-28 / 상태: 설계 확정(구현 대기)

## 배경 / 목표

사용자가 한 컨텍스트(채팅 PiP / 강의 / 화상채널)에서 카메라를 켜면, 다른 컨텍스트로 전환(채팅↔강의↔화상채널) 시 카메라가 **자동으로 켜진 상태로 이어지게** 한다. 끈 상태도 동일하게 이어진다. **Windows·macOS 모두 안정적으로 동작**해야 하며, 최소한 **장치 점유 충돌로 인한 에러가 표면화되지 않아야** 한다.

## 확정 사항

- **전체 이어가기**: 카메라 on/off 상태가 세 컨텍스트 모두에 이어진다. 강의·화상채널은 카메라가 켜지면 **다른 참가자에게 송출**되며, `userEnabled` 기본값이 ON(캠프파이어 정책)이므로 룸 입장 시 자동 송출되는 동작을 수용. (사용자 승인)
- **단일 진실원(SSOT)** = 기존 전역 `useCameraStore.userEnabled` intent.
- **localStorage 영속은 비목표** — in-memory intent가 세션 내 전환을 이미 유지, 기본값 ON이라 새로고침 시에도 ON. 이번 요청 범위 밖.

## 현행 구조 (확인됨)

- `apps/web/src/features/camera/store.ts` — `userEnabled: boolean`(기본 true), `setUserEnabled`, `isInRoom`, `localStream` 등.
- `hooks/useCamera.ts` — `shouldRun = !isInRoom && userEnabled`로 채팅(룸 밖) raw 스트림 acquire/stop. 룸 진입(`isInRoom=true`) 시 raw 스트림 중지. `RESTART_DELAY_MS=200`(Windows 단일점유 충돌 회피).
- `components/CameraPiP.tsx` — 채팅 PiP 토글이 `setUserEnabled` 호출(이미 SSOT 사용).
- `components/RoomCameraSync.tsx` — 강의·화상채널 LiveKit 룸 내 마운트. 현재 `camera-enable-request` 이벤트 수신 + 카메라 트랙을 capture store에 동기화. **입장 시 `userEnabled`를 읽지 않음.**
- `VideoRoom.tsx`(강의)·`VoiceControlBar.tsx`(화상채널) — `handleToggleCam`이 `localParticipant.setCameraEnabled(!isCamOn)`만 호출, `userEnabled` 미반영.
- LiveKit 룸: `video={false}`로 입장(자동 송출 안 함).

## 설계

### A. 룸 입장 시 intent 읽어 자동 송출 (`RoomCameraSync`)

`RoomCameraSync`(강의·화상채널 공용)가 마운트 시 `userEnabled`가 true면 카메라를 자동 송출하되, **장치 핸드오프를 안전하게**:

- 마운트 effect에서 `useCameraStore.getState().userEnabled`가 true이면 자동 송출 시도.
- **핸드오프 지연**: 채팅 raw 스트림이 막 중지된 직후라 OS가 장치를 해제할 시간을 준다(`RESTART_DELAY_MS`와 동급, 예: 300ms 대기 후 `setCameraEnabled(true)`).
- **에러 안전**: `setCameraEnabled`를 try/catch로 감싼다.
  - `NotReadableError`(장치 사용 중, 주로 Windows 핸드오프 경합) → **한 번 더 지연 후 재시도**(예: +400ms). 재시도도 실패하면 조용히 포기(로깅만). **intent(`userEnabled`)는 ON으로 유지** — 일시적 장치 경합으로 이어가기 의도를 잃지 않게(다음 컨텍스트에서 다시 시도).
  - `NotAllowedError`/권한 거부 → intent를 false로 (다시 시도해도 무의미). **자동 송출(백그라운드)의 권한 실패는 토스트 없이 조용히 처리** — 매 룸 입장마다 토스트는 노이즈이고, 룸의 기존 권한 UI(`PermissionErrorOverlay`)와 사용자가 직접 누르는 카메라 토글(이미 토스트)이 피드백을 담당. (단 이미 카메라가 켜져 있으면 중복 호출하지 않음.)
  - 그 외 에러 → 로깅 후 무시. **어떤 경우에도 uncaught 에러/크래시 없음.**
- effect cleanup으로 대기 타이머/재시도 취소(빠른 재전환·언마운트 시 stale 송출 방지).

### B. 룸 토글이 intent 반영 (`handleToggleCam` ×2)

`VideoRoom.handleToggleCam`·`VoiceControlBar.handleToggleCam`에서 `setCameraEnabled(next)` **성공 후** `useCameraStore.getState().setUserEnabled(next)` 호출. 실패(throw) 시 intent 미변경 + 기존 에러 토스트 유지. → 룸에서의 on/off가 다음 컨텍스트로 이어짐.

### C. 채팅 PiP

변경 없음. 이미 `userEnabled` 읽기/쓰기. 룸→채팅 복귀 시 `useCamera`가 `userEnabled`에 따라 raw 스트림 복원(기존 200ms 지연).

### D. 순수/공유 로직

장치 에러 분류·재시도 정책을 작은 순수 헬퍼로 분리해 단위테스트:
`apps/web/src/features/camera/camera-enable.ts` (신규)
```ts
/** setCameraEnabled 실패 시 재시도할지 판정 (장치 일시 점유 = 재시도, 권한거부 = 포기). */
export function shouldRetryCameraError(err: unknown): boolean; // NotReadableError/AbortError류 → true
/** 에러가 권한 거부인지. */
export function isPermissionError(err: unknown): boolean; // NotAllowedError/SecurityError → true
```
RoomCameraSync·toggle이 이 헬퍼로 분기.

## 데이터 흐름

채팅 PiP 토글/룸 토글 → `setUserEnabled` → 컨텍스트 전환 시 `isInRoom` 토글 → (룸 입장) `RoomCameraSync`가 intent 읽어 핸드오프 후 `setCameraEnabled` / (채팅 복귀) `useCamera`가 raw 스트림 복원.

## 에러 / 엣지 (Windows/Mac 안정성 핵심)

- **장치 단일점유 경합(Windows)**: raw 스트림 stop ↔ LiveKit acquire 사이 경합 → 지연 + 1회 재시도로 흡수. 재시도 실패해도 에러 미표면화.
- **macOS**: 보통 다중 acquire 허용이라 경합 적으나 동일 코드로 안전(지연이 무해).
- **권한 거부**: intent false + 1회 토스트, 무한 시도 방지.
- **빠른 연속 전환/언마운트**: cleanup으로 타이머·재시도 취소.
- **userEnabled=false**: 룸 OFF로 시작(현행).
- 모든 `setCameraEnabled`는 try/catch — uncaught 에러 0.

## 테스트

- `shouldRetryCameraError`/`isPermissionError` 순수 함수 단위테스트(NotReadableError→retry, NotAllowedError→permission, 일반 에러→no-retry/no-permission).
- 런타임(chrome-devtools, Mac 환경): 채팅 ON→강의 입장 자동 송출 / 강의에서 끔→채팅 복귀 OFF / 강의↔화상채널 상태 유지 / 콘솔 에러 0.
- Windows 경합은 코드(지연+재시도+catch)로 보장, 가능 시 수동 확인 권고.

## 성공 기준

- 한 컨텍스트의 카메라 on/off가 채팅·강의·화상채널 전환 시 이어짐.
- 강의/화상채널 입장 시 intent ON이면 자동 송출, OFF면 미송출.
- 전환·재시도 과정에서 **콘솔/런타임 에러 미발생**(Windows 장치 경합 포함 graceful).
- `pnpm --filter @campfire/web typecheck/lint/test` 통과(순수 함수 테스트 포함).

## 비목표 (YAGNI)

- localStorage 영속(새로고침 유지), 마이크 상태 이어가기, 디바이스 선택 이어가기.
