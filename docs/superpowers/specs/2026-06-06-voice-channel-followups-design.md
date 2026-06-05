# 화상 채널(VOICE) 후속 수정 — 설계

- 작성일: 2026-06-06
- 범위: 2026-06-05 배포된 화상 채널 재구성(PR #224)의 후속 UX 수정 4건. 강의(Lecture)는 범위 외.
- 관련: [[project_voice_channel_ux_redesign]], `2026-06-05-voice-channel-ux-redesign-design.md`

## 배경 / 문제

운영 배포 후 사용 피드백 4건:
1. **모바일 '카메라 보기' 버튼이 채팅 입력창·컨트롤바와 애매하게 겹침.**
2. **데스크톱 화상채널 우측 채팅이 360px로 좁아 헤더 아이콘들이 복잡함.**
3. **화상 채널 PIP(다른 채널 이동 시 우하단)가 단순 pill이라 카메라/강의 PiP와 사용성이 다름.**
4. **PIP에서 화상채널로 복귀하면 컨트롤바 디자인이 깨짐**(버튼이 좁은 슬롯에 눌려 세로로 줄바꿈).

## 목표

- 모바일 화상 UI 겹침 제거.
- 좁은 채팅 헤더 단순화(케밥 통합).
- 화상 PIP를 **적응형**으로 고도화 — 오디오 우선 현실에 맞춰 평소 컴팩트, 화면공유 시에만 영상.
- 컨트롤바 복귀 깨짐 버그 수정.

## 비목표

- 강의/카메라 PiP 동작 변경.
- 화상 채널 참여자 카메라 타일을 PIP에 띄우기(오디오 우선 — 의도적 제외, 화면공유만 영상).
- 일반 텍스트 채널/DM 헤더 변경.

## 현재 구조 (근거)

- `apps/web/src/features/voice/components/FloatingVoiceBar.tsx` — 단순 pill(🔊채널명+퇴장, 드래그 없음). `fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] right-4 z-40`.
- `apps/web/src/features/voice/components/VoiceMobileSheet.tsx` — '카메라 보기' 트리거 `fixed bottom-20 right-4 z-40 md:hidden`. 컨트롤바(`#vc-controls-slot`, 채팅 입력창 위 `bottom-full z-30`)와 수직 겹침.
- `apps/web/src/features/chat/components/ChatPanel.tsx` — 헤더(`h-12`, 라인 ~487). 데스크톱 아이콘 행 `hidden md:flex`(라인 ~625-708: 검색·@·알림벨·핀·스레드·멤버), 모바일 케밥 `ChatHeaderActionsMenu`(`md:hidden`, 라인 ~710). 분기는 뷰포트 `md`(768px)뿐 — 컨테이너 폭 미감지. `#vc-controls-slot`은 `showVoiceControlSlot`일 때만 렌더(라인 ~809).
- `apps/web/src/features/voice/components/VoiceControlBar.tsx` — 슬롯 탐색 effect(라인 ~87-92): `getElementById('vc-controls-slot-main') ?? getElementById('vc-controls-slot')`, `[pathname]` 키 + `vc-grid-slot-changed` 리스너. **`setTimeout(find,0)` 재시도 없음**. 버튼 컨테이너 `flex flex-nowrap`(라인 ~122), 버튼 폭 제약 없음 → 좁은 슬롯에서 shrink되어 텍스트 세로 깨짐.
- `apps/web/src/features/voice/components/VoiceRoom.tsx` — `VoiceParticipants`는 `setTimeout(find,0)` 재시도 보유(라인 ~37-47). LiveKitRoom은 AppShell `<div className="hidden">` 영구 호스트. 화면공유는 `ScreenShareStage`/`ScreenShareSelector` + `voice-screenshare-changed` 이벤트.
- 강의 PiP 인프라: `apps/web/src/features/video/components/_lib`의 `clampPipPosition`/`getPipPosition`/`getPipDefaultPosition`, 포인터 드래그 패턴(`PiPView`, `CameraPiP`).
- `AppShell.tsx` — `#vc-controls-slot-main`은 `voice.connection && activeChannelId===selectedChannel.id`일 때 `VoiceChannelView` main에 마운트(라인 ~1227). `FloatingVoiceBar`는 접속 중+다른 채널 볼 때 렌더.

## 설계

### #1 모바일 '카메라 보기' 트리거 재배치
`VoiceMobileSheet` 트리거를 컨트롤바 위로 스택해 겹침 제거. 컨트롤바가 채팅 입력창 위(`#vc-controls-slot`, `bottom-full`)에 있으므로, 트리거의 `bottom`을 컨트롤바 높이만큼 더 올린다(예: `bottom-32` 또는 `bottom-[calc(...+env(safe-area-inset-bottom))]`). 아래→위 순서: 채팅 입력창 → 컨트롤바 → '카메라 보기' 트리거. 데스크톱은 기존대로 `md:hidden`.

### #2 좁은 채팅 헤더 케밥 통합
- `ChatPanel`에 옵셔널 prop `compactActions?: boolean`(기본 false) 추가.
- true면 데스크톱 아이콘 행(`hidden md:flex`)을 렌더하지 않고 모든 폭에서 케밥(`ChatHeaderActionsMenu`)을 렌더. false면 현행(뷰포트 분기) 유지.
- `AppShell`의 `renderChatPanel(channel)`이 **화상채널 우측 채팅(360px)일 때만** `compactActions`를 전달. 판단: 해당 ChatPanel이 `VoiceChannelView`의 `chat`으로 렌더될 때(=`channel.type==='VOICE'`이고 데스크톱 분할일 때). 단순화를 위해 `compactActions={channel?.type === 'VOICE'}`로 전달(VOICE 채널 채팅 헤더는 항상 케밥). 일반 텍스트/DM 헤더 불변.

### #3 적응형 화상 PiP (`VoicePiP`, FloatingVoiceBar 대체)
신규 `apps/web/src/features/voice/components/VoicePiP.tsx`(셸) + `VoiceRoom` 내 PiP 콘텐츠 렌더러.

**셸 (AppShell 레벨)** — 위치/드래그/복귀/퇴장만 담당:
- `fixed` 드래그 컨테이너. 위치는 강의 PiP `_lib`의 `getPipPosition/clampPipPosition/getPipDefaultPosition` + 포인터 핸들러(`PiPView` 패턴) 재사용, localStorage 키는 voice 전용(예: `voice-pip-pos`).
- 채널명, 미니 컨트롤: 🎤 마이크 토글, 📞 퇴장. 본문(영상/컴팩트) 클릭 → 화상채널 복귀(`router.push`).
- `#vc-pip-slot` 제공(LiveKit 콘텐츠가 portal).
- `voice-screenshare-changed` 이벤트(기존) 구독 → compact ↔ expanded 크기/레이아웃 전환.
- 렌더 조건: 접속 중 + 보는 채널 ≠ 접속 채널(현 FloatingVoiceBar와 동일). 데스크톱·모바일 공통.

**컴팩트(기본, 화면공유 없음)**: 영상 없이 `🔊 채널명` + 활성화자 표시(말하는 사람 강조) + 컨트롤. 현 pill보다 약간 큰 바.

**확장(화면공유 활성)**: `#vc-pip-slot`에 LiveKit 컨텍스트가 **공유 화면 1개**를 portal로 렌더(강의 PiP처럼 영상). 컨트롤은 오버레이. 카메라 타일은 렌더하지 않음.

**LiveKit 콘텐츠 (VoiceRoom hidden 호스트 내)**:
- `#vc-pip-slot`이 존재하고 화면공유가 활성이면 그 공유 트랙을 mini `<video>`로 portal.
- 활성화자 정보와 본인 마이크 상태를 셸 컨트롤에 노출(이벤트 또는 콜백). 마이크 토글은 LiveKit 컨텍스트에서 `localParticipant.setMicrophoneEnabled` 수행.
- 슬롯 탐색은 그리드와 동일 패턴(`getElementById` + `setTimeout(find,0)` + `voice-screenshare-changed`/pathname 트리거).

**제거**: `FloatingVoiceBar.tsx` 및 AppShell의 렌더.

### #4 컨트롤바 슬롯 재바인딩 (버그픽스)
- `VoiceControlBar`의 슬롯 탐색 effect에 `setTimeout(find,0)` 재시도 추가(그리드 `VoiceParticipants` 패턴과 동일).
- `VoiceChannelView`(또는 AppShell)가 `#vc-controls-slot-main`을 마운트/언마운트하는 시점(접속 채널 뷰 진입)에 `window.dispatchEvent(new Event('vc-grid-slot-changed'))` 발송 → 데스크톱 복귀 시에도 컨트롤바가 재탐색해 넓은 메인 슬롯에 바인딩. 가장 단순하게는 `VoiceChannelView`의 main(슬롯 포함) 마운트 effect에서 발송.
- 방어: 컨트롤바 컨테이너에 `max-w-full` + 좁은 폭에서 가로 스크롤(`overflow-x-auto`) 가드 → 폴백 슬롯에 들어가더라도 버튼이 세로로 깨지지 않음.

## 신규/변경

| 구분 | 대상 | 내용 |
|------|------|------|
| 신규 | `VoicePiP.tsx` | 적응형 PiP 셸(드래그·위치·컨트롤·복귀, `#vc-pip-slot`) |
| 신규 | VoiceRoom 내 PiP 콘텐츠 | 화면공유 영상 portal + 마이크/활성화자 노출 |
| 변경 | `AppShell.tsx` | FloatingVoiceBar→VoicePiP, renderChatPanel `compactActions` 전달 |
| 변경 | `VoiceChannelView.tsx` | main 슬롯 마운트 시 재탐색 이벤트 발송(#4) |
| 변경 | `ChatPanel.tsx` | `compactActions` prop → 케밥 강제(#2) |
| 변경 | `VoiceControlBar.tsx` | setTimeout 재시도 + 가로 넘침 가드(#4) |
| 변경 | `VoiceMobileSheet.tsx` | 트리거 위치 컨트롤바 위로(#1) |
| 제거 | `FloatingVoiceBar.tsx` | VoicePiP로 대체 |

## 데이터/백엔드
- 없음(프론트엔드 전용, 마이그레이션 없음).

## 엣지 케이스
- 화면공유 도중 PiP를 보다가 공유 종료 → `voice-screenshare-changed`로 compact로 축소.
- 여러 명 동시 화면공유 → 기존 `ScreenShareSelector`의 현재 보기 대상(viewingSid) 1개를 PiP에 표시.
- PiP 위치가 화면 밖(리사이즈) → `clampPipPosition`으로 보정.
- `#vc-pip-slot`/`#vc-grid-slot`/`#vc-controls-slot-main` 동시 존재해도 id 유일(서로 다른 id) — 충돌 없음. 단 VoicePiP는 접속 중+다른 채널 볼 때만 → 화상채널 뷰(메인 슬롯 존재)와 PiP는 동시에 안 뜸.

## 테스트
- 단위: `compactActions` 분기, 슬롯 재탐색 트리거.
- Playwright/수동(런타임 QA 필수 — 이전 교훈):
  - 데스크톱: 접속→다른 채널→PiP 컴팩트 표시, 화면공유 시 영상 확장, 드래그·위치저장, 클릭 복귀, **복귀 후 컨트롤바 정상(가로, 안 깨짐)**.
  - 좁은 채팅 헤더가 케밥으로.
  - 모바일: '카메라 보기' 트리거가 컨트롤바와 안 겹침.
  - 회귀: 강의/카메라 PiP, 일반 채널 헤더 불변.

## 구현 시 확인
- 마이크 토글/활성화자/화면공유 감지가 LiveKit 컨텍스트(hidden 호스트) 내에서 동작하는지(셸은 컨텍스트 밖).
- `voice-screenshare-changed` 이벤트의 기존 발신 지점 재사용 가능한지(ScreenShareStage/Selector).
