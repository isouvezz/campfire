# 모바일 화상 채널 입장 플로우 개편 — 설계

- 작성일: 2026-06-06
- 범위: **모바일(md<768)** 화상 채널(VOICE) 입장 UX. 데스크톱은 변경 없음.
- 관련: [[project_voice_channel_ux_redesign]], `2026-06-06-voice-channel-followups-design.md`

## 배경 / 문제

1. **모바일이 화상 강제**: 데스크톱은 화상 미접속이어도 채팅을 읽고 쓸 수 있다(프리조인 main + 우측 채팅 360px). 모바일은 미접속 시 프리조인이 전체화면을 덮고 채팅이 `hidden` → **채팅을 보려면 무조건 화상에 입장**해야 한다.
   - 코드 지점: `VoiceChannelView.tsx`의 `showMainMobile = !isDesktop && !connected` → main(프리조인) 전체폭 렌더 + chat div `hidden`.
2. **'카메라 보기' 버튼 겹침**: 접속 후 모바일에서 떠다니는 '카메라 보기' 트리거(`fixed bottom-[calc(6rem+...)] z-40`, `VoiceMobileSheet.tsx`)가 컨트롤바(`#vc-controls-slot`, 입력창 위 `absolute bottom-full z-30`, `ChatPanel.tsx`)와 화면 하단에서 겹친다.

VOICE 채널도 채팅 메시지를 가지며 `ChatPanel`이 정상 렌더한다(데스크톱에서 미접속 채팅이 동작하는 근거). 따라서 모바일도 채팅을 메인으로 둘 수 있다.

## 목표

- 모바일에서 화상 채널을 열면 **채팅이 메인**으로 바로 보이고, **화상 입장은 옵트인**(상단 바 → 프리조인 바텀시트).
- 접속 후에도 채팅 메인 유지, 카메라 그리드는 상단 바로 열고, **'카메라 보기' 겹침 제거**.
- 데스크톱 동작/레이아웃 완전 불변.

## 비목표

- 데스크톱 화상 채널 레이아웃 변경.
- 강의/카메라 PiP, 화상 PiP(다른 채널 볼 때 `MobileCallBar`) 변경 — 현행 유지.
- 컨트롤바(마이크/카메라/화면공유/퇴장) 기능 변경 — 위치(입력창 위) 유지.

## 설계

### 상태 모델 (모바일 전용, 3상태)

| 상태 | 메인 | 상단 바(채널 헤더 아래) | 카메라/컨트롤 |
|------|------|------------------------|----------------|
| 미접속 | 채팅(ChatPanel) | `🔊 화상 입장 →` | 탭 → 프리조인 바텀시트 |
| 접속 + 이 채널 | 채팅 | `🔴 통화 중 · 카메라 보기` | 탭 → 카메라 그리드 바텀시트 / 하단 컨트롤바(입력창 위) |
| 접속 + 다른 채널 | 그 채널 채팅 | (없음) | 플로팅 `MobileCallBar` (현행 유지) |

### 핵심 변경

1. **`VoiceChannelView.tsx` — 모바일은 main 미렌더, 채팅 항상 메인.**
   - 현재: `showMainMobile = !isDesktop && !connected`로 모바일 미접속 시 main(프리조인)을 전체폭 렌더하고 chat을 `hidden`.
   - 변경: 모바일에서는 `main`을 **렌더하지 않는다**(프리조인/그리드 모두 main 밖으로 이동). 채팅 div는 모바일에서 항상 `flex`(전체폭). `main`은 **데스크톱에서만** 렌더(현행 데스크톱 동작 보존).
   - 결과: 모바일 미접속에도 채팅 접근 가능.

2. **신규 `VoiceMobileBar` (모바일 전용 상단 바 + 시트 오너).**
   - 채널 헤더 바로 아래(채팅 상단)에 위치. `md:hidden`.
   - 미접속: `🔊 화상 입장` → 탭 시 **프리조인 바텀시트** open.
   - 접속(이 채널): `🔴 통화 중 · 카메라 보기` → 탭 시 **카메라 그리드 바텀시트** open.
   - 두 바텀시트의 open 상태를 소유. 시트 동작(backdrop·`role="dialog"`·`aria-modal`·Escape·Android 백버튼(`pushBackHandler`)·바디 스크롤락)은 기존 `VoiceMobileSheet` 패턴 재사용.

3. **프리조인 바텀시트.**
   - `VoicePrejoinPanel`(→`LecturePrejoin`)을 바텀시트 컨테이너로 감쌈. 높이는 콘텐츠에 맞춰(예: `h-[70vh]`~`max-h`) — 전체화면 takeover 금지.
   - 입장 성공(`voice.join`) 후 시트 자동 닫힘.

4. **카메라 그리드 바텀시트 = 기존 `VoiceMobileSheet` 본문 재사용.**
   - 기존 시트 본문(#vc-grid-slot 제공)은 유지하되, **여는 주체를 플로팅 '카메라 보기' 버튼 → 상단 바로 변경**. 플로팅 트리거 버튼 삭제 → 겹침 근본 제거.
   - 구현: `VoiceMobileSheet`의 트리거를 제거하고 `open`을 외부(상단 바)에서 제어하도록 리팩터(시트 본문은 그대로). 또는 `VoiceMobileBar`가 그리드 시트까지 직접 렌더.

5. **상단 바 배치 = `ChatPanel` 헤더 아래 배너 슬롯.**
   - `ChatPanel`에 옵셔널 prop `headerBanner?: ReactNode` 추가 → 채널 헤더 div 바로 아래에 렌더(노드 자체가 `md:hidden`이라 데스크톱 무영향).
   - `AppShell`의 `renderChatPanel`이 VOICE 채널일 때 `headerBanner={<VoiceMobileBar .../>}` 전달. 텍스트/DM 채널은 미전달 → 불변.

6. **AppShell 정리 — 프리조인 햄버거 예외 되돌림.**
   - 직전 추가한 모바일 헤더 hide 조건의 `&& !(selectedChannel?.type === 'VOICE' && !(voice.connection && ...))` 예외는 **불필요해짐**(모바일에서 채팅이 항상 메인이라 ChatPanel 헤더의 햄버거가 항상 존재). 해당 절 제거.
   - `<VoiceMobileSheet />` 렌더(접속+이 채널일 때)는 그리드 시트를 `VoiceMobileBar`가 소유하면 제거/이전.

## 신규/변경

| 구분 | 대상 | 내용 |
|------|------|------|
| 신규 | `VoiceMobileBar.tsx` | 모바일 상단 바 + 프리조인/그리드 바텀시트 오너 |
| 변경 | `VoiceChannelView.tsx` | 모바일 main 미렌더·채팅 항상 메인(데스크톱 불변) |
| 변경 | `ChatPanel.tsx` | `headerBanner?: ReactNode` prop(헤더 아래, md:hidden 노드) |
| 변경 | `AppShell.tsx` | renderChatPanel에 VOICE면 headerBanner 전달, 프리조인 햄버거 예외 제거, VoiceMobileSheet 렌더 정리 |
| 변경/흡수 | `VoiceMobileSheet.tsx` | 플로팅 트리거 삭제, 시트 본문을 외부 제어/이전(겹침 제거) |

## 데이터/백엔드
- 없음(프론트엔드 전용, 마이그레이션 없음).

## 엣지 케이스
- 미접속 상태에서 프리조인 시트 열고 입장 → 시트 닫히고 상단 바가 "통화 중"으로 전환, 채팅 유지.
- 접속 중 그리드 시트 열기 → `#vc-grid-slot` 유일성 유지(데스크톱 main 슬롯은 모바일 미렌더, 시트만 슬롯 제공 — 기존 보장 유지).
- 접속 중 다른 채널로 이동 → 상단 바 없음, 플로팅 `MobileCallBar`가 통화 표시(현행).
- 입장 실패(권한/403) → `voice.joinError`를 프리조인 시트 안에서 표시(현행 `VoicePrejoinPanel` 경로).
- 데스크톱: 모든 변경이 `md:hidden`/`isDesktop` 가드 뒤 → 시각·동작 불변.

## 테스트
- 단위: `VoiceChannelView` 모바일 분기(main 미렌더·chat flex), `ChatPanel` headerBanner 렌더.
- 런타임 QA(필수):
  - 모바일 미접속 화상 채널 → **채팅 바로 보임 + 상단 '화상 입장' 바** + 프리조인 시트로 입장.
  - 접속 후 → 상단 '통화 중·카메라 보기' + 그리드 시트, 하단 컨트롤바, **'카메라 보기' 겹침 없음**.
  - 다른 채널 이동 → 플로팅 콜바(회귀 없음).
  - 데스크톱: 프리조인 main+채팅 360px 불변(회귀 없음).

## 구현 시 확인
- 상단 바를 `ChatPanel` headerBanner 슬롯에 넣을 때 헤더 높이/레이아웃이 깨지지 않는지(헤더 `h-12` 아래 별도 행).
- 그리드 시트 open 제어를 `VoiceMobileBar`로 옮길 때 `vc-grid-slot-changed` 이벤트 발신·슬롯 유일성 유지.
- 프리조인 시트 높이가 키보드/safe-area와 충돌하지 않는지.
