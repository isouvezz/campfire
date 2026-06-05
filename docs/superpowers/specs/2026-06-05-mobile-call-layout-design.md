# 모바일 통화 레이아웃 재설계 — 상단 통화 바 + 확장

- 날짜: 2026-06-05
- 범위: `apps/web` 모바일(md 미만) 통화 UX. 데스크톱 동작 유지. 서버/마이그레이션 변경 없음.
- 방향(승인): **A. 상단 통화 바 + 확장** — 통화 중 채팅 화면에서 헤더 아래 고정 통화 바, 탭하면 풀 통화뷰.

## 배경 / 문제

모바일에서 음성·화상 채널 통화 중 **채팅을 볼 때** UI가 제각각 떠서 "엉망":
- `VoiceControlBar`(마이크·카메라·화면공유·설정·퇴장)가 **채팅 하단**(입력창 위 `#vc-controls-slot`)에 docked → 채팅을 밀고 좁힘. (사용자: "위쪽으로 떠야")
- 화상 채널은 `VideoRoom` `PiPView`가 **플로팅**으로 채팅 위에 뜸.
- `CameraPiP`(모니터링 self-cam, 통화 중엔 `isInRoom`으로 자동 숨김)는 통화 밖에서 채팅 본문을 덮음.
- 통화 컨트롤·내 카메라·참가자가 **단일 통화 표면 없이** 흩어져 있음.

## 현행 구조 (재사용/연결점)

- **음성 채널**: `VoiceRoom`(`features/voice`) → `<LiveKitRoom>` 안에서 `VoiceControlBar`를 `#vc-controls-slot`(ChatPanel 입력창 위, 전역 단일)로 `createPortal`. room context(마이크/카메라/화면공유 토글, 참가자)는 여기 안에서 제공.
- **화상 채널**: `VideoRoom`(`features/video`) `mode='pip'` → `PiPView`(`fixed` 플로팅). `mode='full'`(video 탭 활성) → 참가자 그리드 + `VideoControlBar`(하단).
- **탭 전환**: URL 기반(`tabFromPathname`). video 탭 활성 시 풀 통화뷰, 아니면 채팅/PiP.
- `ChatPanel` 헤더(`h-12`) 아래에 본문/입력. `#vc-controls-slot`은 입력창 위(이번에 데스크톱 전용으로).

## 설계 (Phase 1 — 통화 중 채팅 화면)

### 동작 (모바일, `md:hidden`)
통화 연결 상태이고 **풀 통화뷰가 아닐 때**(채팅 탭), `ChatPanel` 헤더 바로 아래에 **`MobileCallBar`** 고정:

```
┌──────────────────────────┐
│ ☰  # 스터디룸        ⋮   │  헤더(기존)
├──────────────────────────┤
│ [내카메라] 🔊 스터디룸·02:14 │
│ [🎤][📷][↗확장]   [나가기] │  ← MobileCallBar(고정, 레이아웃 점유 OK)
├──────────────────────────┤
│        채팅 메시지         │  ← 가려짐 없음
│ 📎  메시지 입력…   😊 ➤   │
└──────────────────────────┘
```

- 좌측: **내 카메라 작은 썸네일**(카메라 OFF면 이니셜/아이콘). 탭 → 확장.
- 중앙: `🔊/📹 {채널명} · {경과시간}`.
- 컨트롤: **마이크 토글, 카메라 토글, ↗확장**(풀 통화뷰=해당 채널 video 탭으로 이동), **나가기**(퇴장).
- 바는 **in-flow**(헤더 아래, 레이아웃 점유) — 플로팅/오버레이 아님. 채팅 본문은 그 아래로 정상 흐름(가림 없음).

### 모바일에서 억제(숨김)
통화 중 채팅 화면에서 다음을 **모바일 한정 숨김**(통화 바로 일원화):
- `VoiceControlBar` 하단 슬롯 렌더 → 모바일은 `MobileCallBar`로 대체(데스크톱은 기존 하단 바 유지).
- `VideoRoom` `PiPView` 플로팅 → 모바일 숨김(통화 바가 대표, 확장으로 풀뷰 진입).
- (`CameraPiP`는 통화 중 `isInRoom`으로 이미 숨김 → 추가 작업 없음.)

### 컴포넌트/배선
- 새 **`MobileCallBar`** — LiveKit room context 안에서 동작(마이크/카메라 상태·토글·경과시간·self-cam track). `VoiceControlBar`가 쓰는 포털 패턴 재사용하되 **새 상단 슬롯**으로 포털.
- `ChatPanel`: 헤더 아래에 **상단 통화 바 슬롯**(`id="mobile-callbar-slot"`, `md:hidden`, `empty:hidden`) 추가. 기존 `#vc-controls-slot`은 `hidden md:block`(데스크톱 전용)로.
- 음성: `VoiceRoom`이 데스크톱은 `VoiceControlBar`(기존), 모바일은 `MobileCallBar`를 렌더(둘 다 room context 안, 각자 슬롯으로 포털). 또는 `MobileCallBar` 내부에서 `md:hidden` 처리.
- 화상: `VideoRoom`이 `mode='pip'`(=채팅 보는 중)일 때 모바일은 `PiPView` 대신 `MobileCallBar` 렌더. `↗확장`은 해당 채널 video 탭 URL로 이동.
- 공통: 두 경로가 같은 `MobileCallBar`를 쓰되 props로 차이(아이콘 🔊/📹, leave 핸들러, expand 타깃) 주입. self-cam track은 room의 localParticipant 카메라 트랙.

### 경과시간
- room 연결 시각 기준 경과시간 표시(1초 틱). 연결 시각은 room 메타/연결 이벤트에서.

## Phase 2 (후속, 별도 spec/PR)
- 풀 통화뷰(S1) 모바일 다듬기: 컨트롤 접근성(thumb-reach), 참가자 그리드 폭, 최소화/뒤로 동선.
- self-cam 썸네일 인터랙션(확대/전환), 통화 바 드래그/위치 옵션.

## 테스트
- `MobileCallBar` 단위테스트: 표시 조건, 마이크/카메라 토글 콜백, 경과시간 포맷(순수함수 추출), self-cam OFF 시 폴백.
- 회귀: 데스크톱 `VoiceControlBar`/`PiPView` 동작 무변경(브레이크포인트 분리).
- 런타임: 모바일 폭에서 음성·화상 통화 중 채팅 화면에 상단 바 표시·토글·확장·나가기 실증(배포 후/에뮬).
- `pnpm verify` 통과.

## 리스크
- LiveKit room context 접근: `MobileCallBar`는 반드시 `<LiveKitRoom>` 하위에서 렌더(포털은 DOM만 이동, context 유지).
- 음성·화상 두 경로 통합 시 leave/expand 핸들러 차이 — props로 분리.
- `#vc-controls-slot` 데스크톱 전용 전환이 데스크톱 통화 바를 깨지 않도록(브레이크포인트만 변경).
