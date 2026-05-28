# 강의 전체화면 얼굴 오버레이 + presence 설계 스펙

> 작성일: 2026-05-29
> 상태: 브레인스토밍 합의 완료 (오너 spec 검토 대기)

## 목표

얼굴인식 오버레이·presence를 **강의 전체화면(FullRoomBody)** 의 본인 카메라 타일에도 적용한다. 현재는 채팅 PiP·강의 최소화 PiP(`PiPView`)에만 있어, 정작 강의를 전체화면으로 보는 동안엔 얼굴 오버레이도, 얼굴 기반 온라인/자리비움도 동작하지 않는다.

## 합의된 결정 (브레인스토밍)

| 항목 | 결정 |
|---|---|
| 범위 | (A) presence 자동 구동 + (B) 시각 오버레이 **둘 다** |
| 검출 방식 | **오프스크린 video** 단일 검출(본인 카메라 1개), 레이아웃 무관 |
| 표시 — 포커스 큰 타일 | **full**: 초록 박스 + "온라인 N%"필 / 빨강 "자리 비움"필 (PiP와 동일) |
| 표시 — 그리드·조감·사이드 strip | **dot**: 작은 펄스 점만(초록=온라인/빨강=자리비움), 박스·텍스트 없음 |
| 토글 | 기존 '내 화면 얼굴 표시'(`faceOverlayEnabled`) 연동 |

## 비목표 (Out of Scope)

- 타인 참가자 타일에 검출/오버레이(본인 카메라만).
- 새 presence 상태/소켓/DB — 기존 `useReportFacePresence`→스토어→`useFacePresence`(#42) 재사용.
- 검출 로직·FaceOverlay 시각 재설계 — 기존 것 재사용(variant만 추가).

## 배경 (탐색 결과)

- VideoRoom: `mode === 'pip'`→`PiPView`(오버레이·presence 있음), `mode === 'full'`→`FullRoomBody`(**없음**).
- 전체화면에서 본인 카메라 타일은 **3경로**로 렌더(모두 FullRoomBody 트리):
  1. `VideoParticipants`(layout='grid', VideoRoom.tsx:1289-1296) — `ParticipantTileWithBadge compact={birdsEye}` (일반 그리드 + 조감 7×7).
  2. `FocusParticipants` focusedArea(:638) — `ParticipantTileWithBadge` 큰 포커스 타일 1개.
  3. `FocusedAside`(별도 파일, :176) — 포커스 레이아웃 사이드 strip, 자체 `ParticipantTile` 사용. 본인 포함(localParticipant).
- `ParticipantTileWithBadge`(:152)는 `relative` 컨테이너 + `tileRef`, 이미 배지 오버레이를 카메라 타일에 얹음 → FaceOverlay 추가 자리 적합.
- 카메라 스토어 `captureStream`: 룸에선 RoomCameraSync가 본인 LiveKit 카메라 stream으로 채움.
- 기존 자산: `useFaceOverlay(videoEl, enabled)`, `FaceOverlay({state})`, `useReportFacePresence(status)`, `useFacePresence`(#42), `faceOverlayEnabled`(media-settings).
- 충돌: `FullRoomBody`(full)/`PiPView`(pip)/`CameraPiP`(채팅; 룸에선 null) 는 동시에 안 뜸 → 검출기·presence writer 항상 1개.

## 설계

### 1. 단일 오프스크린 검출 — `useLocalFaceDetection` (FullRoomBody)
`apps/web/src/features/camera/hooks/useLocalFaceDetection.ts`:
- 카메라 스토어 `captureStream`에 바인딩한 **오프스크린 `<video>`**(`document.createElement('video')`, muted/playsInline, 화면에 안 붙임)를 만들어 재생.
- 기존 `useFaceOverlay(offscreenVideo, enabled)` 재사용. `enabled = faceOverlayEnabled !== false && !!captureStream`.
- `useReportFacePresence(faceState.status)` 호출 → 강의 전체화면에서도 presence 구동.
- 반환: `FaceOverlayState`.
- captureStream 변경/언마운트 시 video srcObject 정리(누수 방지).
- **왜 오프스크린**: 본인 타일이 grid/focus/조감/strip로 위치·개수·remount가 변해도 검출기를 1개로 고정(중복 검출기·중복 presence writer 방지). 본인 카메라(이미 캡쳐·송출 중)를 1회 더 디코드하는 작은 비용.

### 2. 컨텍스트로 faceState 공유
`apps/web/src/features/camera/face-overlay-context.ts`:
- `LocalFaceContext = React.createContext<FaceOverlayState | null>(null)`.
- FullRoomBody가 `useLocalFaceDetection()` 결과를 `LocalFaceContext.Provider`로 자식(VideoParticipants·FocusParticipants·FocusedAside) 전체에 제공.

### 3. FaceOverlay에 variant 추가
- `FaceOverlay({ state, variant = 'full' })` — `variant: 'full' | 'dot'`.
  - `full`: 현행(박스 + 다크 필[점+텍스트]). 채팅 PiP·강의 PiP는 기본값이라 변화 없음.
  - `dot`: **우상단 펄스 점만**(초록=온라인/빨강=자리비움). 박스·텍스트·필 배경 없음. `loading`이면 둘 다 아무것도 안 그림.

### 4. 본인 카메라 타일에 오버레이 렌더 (3경로)
- `ParticipantTileWithBadge`에 `faceVariant?: 'full' | 'dot'` prop 추가. `isCameraTile && trackRef.participant.isLocal`일 때 `LocalFaceContext` 소비 → `<FaceOverlay state={ctx} variant={faceVariant ?? 'dot'} />` 렌더(컨테이너가 이미 relative).
  - focusedArea(:638) 호출 → `faceVariant='full'`.
  - VideoParticipants 그리드(:1291) 호출 → `faceVariant='dot'`(그리드·조감 공통).
- `FocusedAside`: 본인 타일 렌더(:176) 컨테이너(relative 보장)에 `LocalFaceContext` 소비 → `<FaceOverlay state={ctx} variant='dot' />`.

### 5. 토글/충돌
- `faceOverlayEnabled` OFF → `useLocalFaceDetection`의 enabled=false → useFaceOverlay loading 유지 → facePresent null → 오버레이 미표시 + presence 구동 안 함.
- FullRoomBody/PiPView/CameraPiP 상호 배타 → 어느 순간에도 단일 검출기·단일 presence writer.

## 데이터 흐름
```
FullRoomBody
  └ useLocalFaceDetection (offscreen video ← captureStream)
       → useFaceOverlay → faceState
       → useReportFacePresence → store.facePresent → useFacePresence(#42) → presence 전환
  └ <LocalFaceContext.Provider value={faceState}>
       ├ VideoParticipants → 본인 카메라 타일 → FaceOverlay variant="dot"
       ├ FocusParticipants(focusedArea) → 본인 카메라면 FaceOverlay variant="full"
       └ FocusedAside(strip) → 본인 타일 → FaceOverlay variant="dot"
```

## 에러/엣지
- 카메라 OFF(captureStream null) → enabled=false → 오버레이/presence 없음(정상).
- 본인이 포커스↔비포커스 전환 시: 검출기는 그대로(오프스크린), 오버레이 위치만 focusedArea↔strip로 이동하며 variant도 full↔dot 자연 전환.
- 검출 미지원/로드 실패 → loading 유지 → 점/박스 미표시, presence 영향 없음.
- 조감(아주 작은 타일)도 점은 표시(요청). 박스/% 없어 번잡하지 않음.

## 테스트
- 검출·presence·face-presence 로직은 기존 테스트 보유(재사용). 본 작업 신규는 글루(오프스크린 video 훅·컨텍스트·variant 렌더)라 typecheck/lint + 런타임 검증 중심.
- `FaceOverlay` variant는 순수 렌더 — 필요 시 가벼운 컴포넌트 테스트(dot variant는 점만, full은 박스+필) 추가 가능(선택).
- 런타임(강의 전체화면): 포커스=박스+필, 그리드/조감/strip=점, 얼굴 가림 1분→자리비움, 토글 OFF→사라짐.

## Review Gate
VideoRoom·FocusedAside·camera 훅/컴포넌트(영상 UI). livekit 토큰/webhook 코어·auth·migration 미변경, 신규 라우트/DB/소켓 없음 → **Review Gate 아님**.

## 파일 구조 요약
- **Create**
  - `apps/web/src/features/camera/hooks/useLocalFaceDetection.ts` — 오프스크린 검출 + presence 리포트.
  - `apps/web/src/features/camera/face-overlay-context.ts` — `LocalFaceContext`.
- **Modify**
  - `apps/web/src/features/camera/components/FaceOverlay.tsx` — `variant: 'full' | 'dot'`.
  - `apps/web/src/features/video/components/VideoRoom.tsx` — FullRoomBody에서 `useLocalFaceDetection` + Provider; `ParticipantTileWithBadge` faceVariant + 본인 카메라 타일 오버레이; focusedArea='full'/grid='dot'.
  - `apps/web/src/features/video/components/FocusedAside.tsx` — 본인 타일에 FaceOverlay(dot).
