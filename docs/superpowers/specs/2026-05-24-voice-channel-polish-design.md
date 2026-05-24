# 음성채널 완성도 개선 설계 (Voice Channel Polish)

**작성일:** 2026-05-24
**목표:** 음성채널 UX를 디스코드 수준 완성도로 끌어올린다. "미완성/나사 빠진" 느낌의 구멍을 메우는 것이 1순위.

**아키텍처:** 기존 LiveKit(`@livekit/components-react`) 기반 구조 유지. 우측 패널은 **참가자 목록 전용**으로 단순화하고, 통화 컨트롤은 **메인 영역 하단 플로팅 바**로 분리한다. 화면공유는 기존 메인 상/하 분할(`ScreenShareStage` + `#vc-share-slot` portal) 유지하며 라벨만 보강.

**기술스택:** Next.js App Router, LiveKit components-react, Tailwind, Zustand 불필요(로컬 state + window 이벤트), vitest.

---

## 범위 (Scope)

확정된 범위는 **P0 전체 + 선택된 P1**. **모더레이션·PTT·입퇴장 사운드·시어터/포커스 토글·화질선택·에코테스트는 제외.**

### 포함
- **P0** (완성도 구멍): 커스텀 타일(아바타/발언링/배지), 연결 상태 UI, 입장 실패 토스트, 빈 상태
- **레이아웃 개편**: 우측 패널 1컬럼 + 너비 `md:w-72`(강의 패널과 동일), **컨트롤 플로팅 바 분리**
- **P1 선택분**: Deafen, 참가자별 볼륨/로컬 음소거, 연결 품질 인디케이터, 화면공유 라벨
- **리팩터**: `VoiceRoom.tsx`(380줄) 컴포넌트 분리

### 제외 (이번 스펙 아님)
강사용 모더레이션(음소거/내보내기), PTT, 입퇴장 사운드, 시어터 모드, 카메라 그리드/포커스 토글, 화질 선택, 에코 테스트, 코덱/대역폭 옵션.

---

## 레이아웃 개편

### 우측 참가자 패널
- 너비: **`md:w-72`**(288px) — 강의 `ParticipantsPanel`과 동일. 모바일은 기존 하단 패널 유지(`md` 미만).
- 참가자 그리드: **2컬럼 → 1컬럼**(`grid-cols-1`). 좁은 폭에서 타일이 충분히 보이도록 세로 스택.
- 패널 구성(위→아래): **헤더**(🔊 채널명 + 연결상태 점 + 전체화면 토글) → **참가자 타일 리스트(1컬럼, 스크롤)**.
- 패널에서 **컨트롤 바 제거**(아래 플로팅 바로 이동).

### 통화 컨트롤 — 플로팅 바
- 위치: **메인(채팅) 컬럼 하단, 가로 중앙, 채팅 입력창 바로 위**에 떠 있는 알약(pill) 형태. 레이아웃을 밀지 않도록 floating(absolute, 메인 컬럼 기준), 음성 연결 중일 때만 표시.
- 구성: **마이크(+기기 드롭다운) · 카메라(+기기 드롭다운) · 화면공유 · Deafen · 설정 · 퇴장**. 기존 색상 규칙 유지(마이크 OFF=빨강, 화면공유 ON=파랑).
- 화면공유 분할 시에도 채팅 입력창 위(메인 하단)에 위치하므로 충돌 없음.
- 근거: 통화 컨트롤은 채널 전역 동작이라 좁은 우측 패널에 구겨넣기보다 Zoom/Meet/디스코드식 하단 중앙 플로팅이 발견성·일관성이 높다.

---

## P0 — 완성도 구멍 메우기

### 1. VoiceTile (커스텀 참가자 타일)
LiveKit 기본 `ParticipantTile` 대신 직접 렌더하여 아바타 fallback·배지·발언링을 제어.
- **카메라 ON**: 영상(`VideoTrack`), 16:9.
- **카메라 OFF**: 유저 **아바타/이니셜**(사이드바와 동일 패턴: `userName.charAt(0)` 또는 `AvatarWithStatus`).
- **발언 표시**: `isSpeaking` 시 타일 테두리 **초록 링**(`ring-2 ring-green-400`). 사이드바와 동일 톤.
- **배지**: 좌하단 **이름** + **음소거 아이콘**(`isMicrophoneEnabled=false`면 빨강 MicOff).
- 데이터: `useParticipants()` + `useTracks([Camera])`. 화면공유는 타일에서 제외(스테이지 전용).

### 2. 연결 상태 UI
- 패널 헤더에 상태 점/텍스트: `연결 중…` / `연결됨`(초록) / `재연결 중…`(노랑) / `끊김`(빨강). 출처: LiveKit `RoomEvent.ConnectionStateChanged`(`ConnectionState`).
- **입장 실패 토스트**: 현재 `useVoiceChannel.joinError`가 silent → AppShell에서 구독해 실패 시 `toast(joinError, 'error')`. join 성공 시 클리어.

### 3. 빈 상태
- 참가자가 본인 1명뿐이면 리스트 하단에 "아직 아무도 없어요" 안내(연한 텍스트).

---

## P1 — 디스코드 핵심 (선택분)

### 4. Deafen (상대 소리 끄기)
- 플로팅 바에 헤드폰 버튼. ON 시 **모든 원격 오디오 음소거**(`room.remoteParticipants` 순회 `setVolume(0)`, 신규 참가자도 적용) + **마이크 자동 음소거**(디스코드 동작). OFF 시 복원(개별 볼륨/음소거 상태는 유지).
- 로컬 전용 상태(서버 전파 없음).

### 5. 참가자별 볼륨 / 로컬 음소거
- 타일 **호버 시 메뉴 버튼**(우상단) → 작은 팝오버: **볼륨 슬라이더(0~100%)** + **음소거 토글**.
- 구현: `RemoteParticipant.setVolume(0~1)`. 볼륨은 `clampVolume`(0~1)로 방어. 로컬 전용.

### 6. 연결 품질 인디케이터
- 타일 우상단(또는 패널 헤더)에 **신호 막대 아이콘**. 출처: LiveKit `participant.connectionQuality`(`Excellent`/`Good`/`Poor`). poor일 때만 강조(노랑/빨강), 그 외 은은하게.

### 7. 화면공유 라벨
- `ScreenShareStage` 큰 화면·썸네일에 **"OOO님의 화면"** 라벨 오버레이(참가자 name).
- 큰 화면 좌상단 라벨, 썸네일 하단 라벨. **보기 중지**(포커스 해제) 버튼은 멀티 공유 시 노출.
- (시청자 수는 LiveKit 표준 API로 신뢰 산출이 어려워 이번 범위 제외 — 라벨까지만.)

---

## 리팩터

`VoiceRoom.tsx`(현 380줄, 5개 컴포넌트 혼재)를 `features/voice/components/`로 분리:
- `VoiceTile.tsx` — 참가자 타일(아바타/발언링/배지/볼륨 메뉴/품질)
- `VoiceControlBar.tsx` — 플로팅 컨트롤 바(마이크/카메라/화면공유/deafen/설정/퇴장 + 기기 드롭다운)
- `ScreenShareStage.tsx` — 기존 스테이지 + 라벨
- `DeviceDropdown.tsx` — 중복 제거(VoiceRoom 인라인 + 기존 livekit/DeviceDropdown 통합)
- `monitors.tsx` — `ParticipantStateMonitor`/`ParticipantPresenceMonitor`/연결상태 모니터
- `VoiceRoom.tsx` — `LiveKitRoom` + 위 컴포넌트 조립만

`features/voice/components/_lib.ts`에 순수 헬퍼 추가:
- `clampVolume(n): number` (0~1)
- `connectionStateLabel(state): { text, tone }` (연결상태 → 라벨/색)
- `pickTileAvatar(participant): { kind: 'video'|'avatar', ... }` (영상 유무 판단)
- `connectionQualityTone(q): tone`

---

## 데이터 흐름 / 경계

- LiveKit 룸 컨텍스트는 우측 `VoicePanel`의 `LiveKitRoom` 내부에 유지(채팅 리마운트 방지). `ScreenShareStage`는 기존대로 `#vc-share-slot`로 portal.
- 플로팅 컨트롤 바는 **LiveKitRoom 컨텍스트 내부**에 있어야 `useLocalParticipant`를 쓸 수 있음 → 컨트롤 바도 portal로 메인 하단 슬롯(`#vc-controls-slot`)에 렌더(스테이지와 동일 패턴). AppShell이 음성 연결 시 슬롯 제공.
- 연결 상태/입장 실패는 기존 `voice-participant-states`와 동일하게 window 이벤트 또는 `useVoiceChannel` 노출로 AppShell이 소비.

## 에러 처리
- 입장 실패: 토스트. 재연결: 헤더 상태 표시(LiveKit 자동 재연결). 기기 변경 실패: 기존 catch 유지.
- 볼륨/음소거/deafen 실패: 무해하게 무시(로컬 동작).

## 테스트
- **단위(vitest)**: `clampVolume`, `connectionStateLabel`, `connectionQualityTone`, `pickTileAvatar`, deafen 대상 산출 로직.
- **운영 QA 체크리스트**(자동화 불가한 LiveKit UI, 강의실+다계정):
  - 카메라 OFF 타일 아바타/이니셜 표시, 발언 시 초록 링, 이름·음소거 배지
  - 1컬럼 목록 + 너비 강의와 동일
  - 플로팅 컨트롤 바 위치/동작(마이크/카메라/공유/deafen/설정/퇴장)
  - 연결 중/재연결/끊김 상태 표시, 입장 실패 토스트
  - deafen 시 상대 소리·본인 마이크 음소거, 해제 복원
  - 타일 호버 볼륨/음소거, 연결 품질 아이콘
  - 화면공유 "OOO님의 화면" 라벨

## 구현 순서(권장)
P0(타일·연결상태·빈상태) + 레이아웃 개편(1컬럼/너비/플로팅 바) → P1(deafen → 볼륨 → 품질 → 공유 라벨) → 리팩터는 각 작업 중 자연스럽게 분리.
