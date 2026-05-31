# 강의 입장 전 카메라·마이크 미리보기(Prejoin) 설계

**작성일:** 2026-05-31
**상태:** 설계 승인됨(구두) → 구현 계획 진행

## Goal

강의 "참여" 버튼 화면을 입장 전 **카메라 미리보기 + 마이크 레벨 + 기기 선택** prejoin으로 바꿔, 카메라/마이크 연동에 어려움을 겪는 사용자가 **입장 전에** 기기 문제를 발견·해결하게 한다.

## 배경 (현재)

- 사이드바 "강의 입장" → `VideoPanel`의 미연결 화면(`VideoPanel.tsx:122-136`): 비디오 아이콘 + "전체 강의실 강의 세션에 참여하시겠습니까?" + "조별 활동은 사이드바의 화상 채널을 이용하세요" + `[강의 참여]` 버튼뿐인 빈 화면. 클릭 시 `onConnect(classId)` → LiveKit 룸 연결.
- 권한/기기 문제는 **입장 후** `PermissionErrorOverlay`로 뒤늦게 드러남(prejoin 없음).
- **기기 인계는 이미 배선됨**: `VideoRoom.tsx:1736-1738`이 미디어 설정(`getMediaSettings()`)의 `videoInputId`/`audioInputId`를 LiveKit `videoCaptureDefaults`/`audioCaptureDefaults`로 사용. 즉 prejoin이 같은 스토어(`lib/media-settings.ts`)에 저장만 하면 입장에 자동 반영됨.
- 마이크 레벨 계산 로직은 `MediaSettingsModal.tsx`의 MicrophoneTab(AudioContext + analyser, ~482-620)에 이미 존재.

## 결정 사항 (브레인스토밍 합의)

1. **범위**: 강의실 참여 화면(`VideoPanel` 미연결)만. 화상/음성 채널은 비목표.
2. **권한 거부/기기 없음**: 인라인 경고 표시 후 **입장 허용**(`[강의 참여]` 버튼 계속 활성). 카메라 없는 사용자도 청강 가능해야 하므로.
3. **구성**: 미리보기 + 마이크 레벨 + 기기 선택 드롭다운만. ON/OFF 토글·스피커 테스트·강제 카메라는 비목표.
4. 기존 "조별 활동은 사이드바의 화상 채널을 이용하세요" 문구 **제거**.

## 컴포넌트

### `LecturePrejoin` (신규, `apps/web/src/features/video/components/LecturePrejoin.tsx`)
Props: `{ classId: string; isConnecting: boolean; error: string | null; onJoin: () => void }`.

UI 구성:
- 카메라 **미리보기** `<video>`(muted·playsInline·거울 `scale-x-[-1]`).
- **마이크 레벨 바**(`MicLevelMeter`, 아래).
- **카메라 선택** / **마이크 선택** 드롭다운(`<select>`), `enumerateDevices()`의 videoinput/audioinput.
- `[강의 참여]` 버튼(기존 동작 유지, 항상 활성, `isConnecting`이면 "연결 중…").
- 외부 `error`(기존 connect 에러)도 그대로 표시.

동작:
- 마운트 시 `getUserMedia({ video: {deviceId?}, audio: {deviceId?} })`로 미리보기 스트림 1개 취득 → `<video>`에 연결 + 오디오 트랙을 `MicLevelMeter`로 전달.
  - deviceId는 저장된 `getMediaSettings().videoInputId/audioInputId` 우선, 없으면 default(`facingMode:'user'`/기본 마이크).
- 기기 드롭다운 변경 → `saveMediaSettings({ videoInputId | audioInputId })` 저장 + 미리보기 스트림 재취득(이전 스트림 stop 후).
- `[강의 참여]` 클릭 → **미리보기 스트림 트랙 전부 stop**(device-in-use 방지) → `onJoin()`(=기존 `onConnect(classId)`). LiveKit이 저장된 deviceId로 캡쳐 시작(이미 배선됨).
- 언마운트 시 스트림 stop + `MicLevelMeter`가 AudioContext 정리.
- 권한 미부여로 기기 라벨이 비면, `getUserMedia` 자체가 권한을 얻으므로 별도 enumerate 트릭 불필요(미리보기 취득이 곧 권한 요청).

### `MicLevelMeter` (신규/추출, `apps/web/src/features/camera/components/MicLevelMeter.tsx`)
- Props: `{ stream: MediaStream | null }` (또는 audio track). AudioContext + AnalyserNode로 RMS 계산해 0~1 레벨 바 렌더(16칸 게이지, 기존 MediaSettingsModal 스타일 재사용).
- 정리: 언마운트 시 `cancelAnimationFrame` + `AudioContext.close()`.
- `MediaSettingsModal`의 MicrophoneTab도 이 컴포넌트를 쓰도록 리팩터(로직 1소스). 단 MediaSettingsModal은 자체 stream을 만들어 넘김(기존 동작 유지).

## 권한 거부 / 기기 없음 처리

- 미리보기 `getUserMedia` 실패 시 `getMediaPermissionMessageFromError(err)`(`features/video/components/_lib.ts`)로 메시지 분류.
- 미리보기 자리에 **인라인 안내 카드**: 분류된 메시지 + "브라우저 주소창 좌측 자물쇠 → 권한에서 카메라·마이크 허용" + **[다시 시도]** 버튼(재 `getUserMedia`).
- **`[강의 참여]` 버튼은 계속 활성** — 경고만 하고 입장은 허용.
- 기기 없음(NotFoundError)도 동일하게 인라인 안내 + 입장 허용.

## VideoPanel 변경

`VideoPanel.tsx`의 미연결 블록(122-136)을:
```tsx
return (
  <div className="flex h-full ...">
    <LecturePrejoin classId={classId} isConnecting={isConnecting} error={error} onJoin={() => onConnect(classId)} />
  </div>
);
```
로 교체. "조별 활동은 사이드바의 화상 채널을 이용하세요" 문구 제거. (PiP/비활성 탭에서는 기존대로 `if (!isActiveTab) return null;` 유지 — prejoin 미리보기는 전체 탭일 때만.)

## 데이터 흐름 요약

```
LecturePrejoin mount
  → getMediaSettings()로 deviceId 읽기 → getUserMedia(preview)
  → <video> + MicLevelMeter
기기 변경 → saveMediaSettings({videoInputId|audioInputId}) + preview 재취득
[강의 참여] → preview tracks stop → onConnect(classId)
  → VideoRoom: getMediaSettings() → videoCaptureDefaults/audioCaptureDefaults (이미 배선)
```

## 에러 처리

- 미리보기 getUserMedia 실패 → 인라인 안내 + 입장 허용(위).
- AudioContext 미지원/실패 → 레벨 바만 비활성(미리보기·입장엔 영향 없음).
- 기기 변경 재취득 실패 → 이전 스트림 유지 + 토스트/인라인 경고, 입장 가능.

## 테스트 (솔직한 한계)

- `getUserMedia`·`AudioContext`·`enumerateDevices`는 DOM/브라우저 API라 단위테스트 표면이 얇다.
- **단위테스트 대상**: `getMediaPermissionMessageFromError`(이미 있음, 회귀 확인) 및 추출 시 순수 헬퍼.
- 컴포넌트 동작(미리보기·레벨·기기 인계·입장)은 **typecheck/build + 운영 스모크**로 검증(기존 카메라 기능과 동일 방식). MicLevelMeter 추출 후 MediaSettingsModal 마이크탭 회귀 없음 확인.

## 파일 영향 요약

| 파일 | 변경 |
|---|---|
| `apps/web/.../video/components/LecturePrejoin.tsx` (신규) | prejoin 패널 |
| `apps/web/.../camera/components/MicLevelMeter.tsx` (신규) | 마이크 레벨 바(추출) |
| `apps/web/.../components/ui/MediaSettingsModal.tsx` | MicrophoneTab이 MicLevelMeter 재사용(동작 동일) |
| `apps/web/.../video/components/VideoPanel.tsx` | 미연결 블록 → LecturePrejoin, "조별 활동…" 제거 |

## 비목표 (YAGNI)

- 화상/음성 채널 prejoin.
- 카메라/마이크 ON·OFF 토글(입장 후 기존 컨트롤).
- 스피커 테스트(설정 모달에 이미 있음).
- 카메라 강제(권한 없으면 입장 차단) — 경고 후 허용으로 결정.
- LiveKit connect 경로 변경 — 이미 `videoCaptureDefaults`/`audioCaptureDefaults` 배선돼 있어 불필요.
