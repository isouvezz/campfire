# 채팅 카메라 PiP 장치(카메라·마이크) 선택 — 설계

- **작성일**: 2026-05-29
- **브랜치**: `worktree-feat+chat-pip-device-select`
- **상태**: 설계 합의 완료, 구현 대기

## 1. 배경 / 문제

현재 캠프파이어는 강의·화상·음성 채널에 **입장하기 전**엔 본인이 사용할 카메라/마이크 장치를 정할 방법이 사실상 없다.

확인된 현황:

- **카메라**: 상단 `CameraToggleButton` 옆 작은 `⌄`(`CameraDeviceMenu`)에서 선택은 가능하나, 정작 본인 영상이 보이는 **PiP(`CameraPiP`) 안에는 선택 UI가 없어** 발견성이 낮다.
- **마이크**: 채팅 컨텍스트(`useCamera`)는 **video만** `getUserMedia` 하므로 마이크 스트림·선택 UI가 전혀 없다. `audioInputId`는 `media-settings`에 필드만 있고, 강의/화상방 안의 `MediaSettingsModal`에서만 설정 가능하다.
- **근본 갭**: 강의/화상/음성 입장 시 `LiveKitRoom` options에 저장된 `videoInputId`/`audioInputId`가 capture defaults로 주입되지 않는다(`VideoRoom.tsx`, `VoiceRoom.tsx`의 `audioCaptureDefaults`엔 `deviceId` 없음, `videoCaptureDefaults` 자체 없음). 그래서 채팅에서 장치를 골라놔도 입장 시 **브라우저 기본 장치로 잡혀** 방 안에서 다시 골라야 한다 → "입장 전엔 정할 수 없다"는 체감의 진짜 원인.

## 2. 목표 / 비목표

### 목표

1. 채팅 카메라 PiP 안에서 **카메라·마이크 장치를 둘 다 선택**할 수 있게 한다(선택값 저장).
2. 채팅에서 정한 장치가 **강의·화상·음성 채널 입장 시 실제 capture 장치로 적용**되게 한다.
3. 카메라 장치 선택 UI를 **PiP로 일원화**한다(상단 토글 버튼의 `⌄` 메뉴 제거).

### 비목표 (YAGNI)

- 마이크 입력 레벨 미터/실시간 미리보기 (채팅에 마이크 스트림 상시 유지 안 함)
- 스피커(audio output) 선택
- 배경 효과 등 그 외 `MediaSettings` 항목

## 3. 사용자 결정 사항 (확정)

| 항목 | 결정 |
| --- | --- |
| PiP에 넣을 범위 | 카메라 + 마이크 **선택만** (미리보기 없음) |
| 마이크 장치 이름 표시 | 셀렉터 열 때 **마이크 권한 1회 요청** 후 트랙 즉시 해제 → 실제 이름 표시 |
| 상단 카메라 `⌄` 메뉴 | **PiP로 일원화** (상단 메뉴 제거) |
| 입장 시 장치 적용 범위 | **강의(VideoRoom) + 화상/음성(VoiceRoom) 모두** |

## 4. 설계

### 4.1 신규 컴포넌트 `PipDeviceMenu.tsx`

위치: `apps/web/src/features/camera/components/PipDeviceMenu.tsx`

PiP 하단 컨트롤바에 두는 단일 버튼(아이콘) → 드롭다운. 드롭다운은 **카메라**(videoinput)와 **마이크**(audioinput) 두 그룹을 헤더로 구분해 표시한다.

**열 때 동작 (`open === true`):**

1. `navigator.mediaDevices.enumerateDevices()`로 `videoinput`·`audioinput` 목록을 로드.
2. **마이크 라벨이 비어 있으면**(권한 미부여 신호) `navigator.mediaDevices.getUserMedia({ audio: true })`를 **1회** 호출 → 즉시 `stream.getTracks().forEach(t => t.stop())`로 해제 → `enumerateDevices()` 재호출로 실제 라벨 확보. 권한 거부(`NotAllowedError`) 시엔 익명 목록을 그대로 표시(프롬프트 재요청 안 함).
   - 카메라 라벨은 채팅에서 이미 카메라 권한이 부여된 경우 채워져 있다. 비어 있어도 별도 카메라 권한 요청은 하지 않는다(카메라는 PiP가 이미 스트림을 점유하거나 사용자가 토글로 제어).

**선택 동작:**

- **카메라 선택**: `saveMediaSettings({ videoInputId })` 저장 후, `CameraDeviceMenu`의 재시작 트릭을 그대로 이식 — `useCameraStore`의 `userEnabled`를 false→true로 토글하고, 기존 트랙의 `ended` 이벤트(최대 300ms timeout)를 기다린 뒤 재활성화하여 `useCamera`가 새 `videoInputId`로 `getUserMedia`를 다시 실행하게 한다.
- **마이크 선택**: `saveMediaSettings({ audioInputId })` 저장만. 채팅엔 마이크 트랙이 없으므로 재시작 불필요.

**기타:**

- 현재 선택값(`videoInputId`/`audioInputId`)을 각 그룹에서 orange 하이라이트.
- 외부 클릭 시 닫기(`mousedown` 문서 리스너) — 기존 패턴 재사용.
- 드롭다운 레이어는 PiP 컨테이너(`z-[90]`)보다 위에 오도록 한다.

### 4.2 `CameraPiP.tsx` 수정

- 하단 컨트롤바 버튼 영역(최소화 버튼·카메라 토글 옆, 현행 `~227–240`행)에 `<PipDeviceMenu />`를 추가.
- 드래그 핸들과의 충돌은 기존 `onPointerDown`의 `closest('button')` 가드로 이미 보존되므로 추가 처리 불필요.

### 4.3 `CameraToggleButton.tsx` 수정 (일원화)

- `import { CameraDeviceMenu }`와 `{!isBlocked && <CameraDeviceMenu />}`(현행 54행) 제거. 상단 버튼은 카메라 켜기/끄기 토글만 남긴다.

### 4.4 `CameraDeviceMenu.tsx` 제거

- 사용처가 없어지므로 파일 삭제. 카메라 선택 로직은 `PipDeviceMenu`로 흡수.
- 기존 테스트 `__tests__/CameraDeviceMenu.test.tsx`의 케이스는 `PipDeviceMenu.test.tsx`로 이전·확장한다.

### 4.5 입장 시 선택 장치 적용 — `VideoRoom.tsx` + `VoiceRoom.tsx`

두 파일의 `LiveKitRoom` `options`에서 저장된 deviceId를 capture defaults로 주입한다:

```ts
const ms = getMediaSettings();
// ...
options={{
  videoCaptureDefaults: ms.videoInputId ? { deviceId: ms.videoInputId } : undefined,
  audioCaptureDefaults: {
    ...(ms.audioInputId ? { deviceId: ms.audioInputId } : {}),
    autoGainControl: ms.autoGainControl,
    echoCancellation: true,
    noiseSuppression: true,
  },
}}
```

- deviceId가 없으면 주입하지 않아 브라우저 기본 동작을 유지한다.
- LiveKit token 발급·webhook 등 Review Gate 금지 영역은 건드리지 않는다(capture defaults는 클라이언트 룸 옵션이라 허용 범위).

## 5. 데이터 / 저장

기존 `media-settings`(`localStorage 'campfire:media-settings:v1'`)의 `videoInputId`·`audioInputId` 필드를 그대로 사용한다. **스키마 변경 없음.** 채팅에서 `audioInputId`를 쓰는 경로가 새로 생기는 것뿐이다.

## 6. 엣지 케이스

- **마이크 권한 거부**: 익명 라벨(`마이크 N`)로 표시하고 더 이상 프롬프트하지 않는다. 선택은 deviceId가 있으면 가능.
- **`enumerateDevices`/`getUserMedia` 미지원 환경**: 해당 그룹을 "장치 없음"으로 표시(기존 `CameraDeviceMenu` 가드 재사용).
- **저장된 장치가 입장 시점에 사라짐**: LiveKit이 capture 실패를 `onMediaDeviceFailure`로 처리(기존 핸들러 존재). 추가 처리 안 함.
- **모바일 OverconstrainedError**: 카메라는 기존 `useCamera`가 `deviceId: { ideal }`로 완화 처리. capture defaults의 deviceId는 LiveKit 기본 동작을 따른다(별도 완화 미도입 — 비목표).

## 7. 테스트 계획

`apps/web/src/features/camera/__tests__/PipDeviceMenu.test.tsx` 신규:

1. 열면 카메라/마이크 목록을 렌더한다.
2. 카메라 선택 시 `videoInputId`가 `media-settings`에 저장되고 `userEnabled` 토글(재시작 트릭)이 발생한다.
3. 마이크 선택 시 `audioInputId`가 저장된다.
4. 마이크 라벨이 비어 있을 때 `getUserMedia({ audio: true })`가 1회 호출되고 트랙이 정지된다.
5. (회귀) 기존 `CameraDeviceMenu.test.tsx`의 카메라 케이스 이전.

`VideoRoom`/`VoiceRoom`의 options 주입은 단위 테스트 난도가 높아(LiveKitRoom 통합) **로컬 런타임 수동 검증**으로 확인한다: 채팅에서 비기본 카메라/마이크 선택 → 강의·음성 입장 → 선택 장치로 publish 되는지.

## 8. Definition of Done

- `pnpm verify`(lint + typecheck + test) exit 0.
- `PipDeviceMenu` 신규 테스트 통과, 기존 camera 테스트 회귀 없음.
- 금지 영역(Prisma migrations, NextAuth, Socket.io room/event, LiveKit token/webhook, .env, deploy.sh) 미수정.
- 비밀정보 패턴 staged diff에 없음.
- 런타임 수동 검증: 채팅 PiP에서 카메라·마이크 선택이 강의/화상/음성 입장 시 실제 적용됨을 확인.
