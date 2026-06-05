# 화상 채널(VOICE) UX 재구성 — 설계

- 작성일: 2026-06-05
- 범위: VOICE 타입 화상 채널의 UI/UX 및 입장 동작. **강의(Lecture)는 범위 외.**
- 상태: 설계 확정 대기

## 배경 / 문제

화상 채널 사용성에 대한 불만이 누적됨. 핵심은 두 가지로 정리됨:

1. **경계 모호** — 화상 채널은 우측 좁은 패널(`w-72`)에 카메라 그리드가 끼어 있고 채팅이 메인이라, 화상에 참여 중이라는 감각이 약하고 "내가 지금 어디에 있는지"가 흐림.
2. **암묵적 입장** — 채널을 클릭하는 순간 자동으로 LiveKit에 접속됨(프리조인 없음). 의도치 않은 접속/혼란.

이를 디스코드형 모델로 재구성한다: **화상 채널을 카메라 그리드가 메인인 독립 뷰로 승격**하고, **명시적 입장/퇴장**을 도입하며, 접속 상태를 분명히 보여준다.

## 목표

- 화상 채널 뷰에서 **카메라 그리드가 메인, 채팅이 우측 서브**(가변 그리드 + 고정폭 채팅 ~360px, 접기 가능).
- **명시적 입장**: 채널 클릭은 뷰 열기일 뿐, 접속은 프리조인의 `입장` 버튼으로만.
- **명시적 퇴장 + 디스코드형 연결 유지**: 접속 중 다른 채널을 봐도 연결 유지, 영구 플로팅 컨트롤로 위치/상태 표시.
- **모바일**: 채팅이 메인, 화상 전용 UI는 플로팅.
- 사이드바 화상 채널 참여자 목록에 **실제 프로필 아바타** 표시.

## 비목표 (Non-goals)

- 강의(Lecture, `class-{classId}` 룸) 동작 변경.
- 강의+화상 채널 동시 접속 규칙 변경.
- 카메라 자동 켜짐 관련 변경(이미 입장 시 카메라/마이크 OFF이며 문제 아님으로 확인됨).
- 카메라 ON(화상 참여) 상태를 사이드바에 표시하는 기능(별건, 이번 범위 외).

## 현재 구조 요약 (근거)

- 채널 클릭 → `voice.join(channelId)` 즉시 호출 → `/api/v1/voice/{id}/join` → LiveKit 토큰 → `setConnection()` → `VoicePanel` 마운트. 프리조인 단계 없음.
  - `apps/web/src/components/layout/AppShell.tsx:954` (`onVoiceJoin`)
  - `apps/web/src/features/voice/hooks/useVoiceChannel.ts:207` (`join`)
- 접속 시 메인(`<main>`)에는 그 채널의 `ChatPanel`(채팅), 우측에 `VoicePanel`(카메라 그리드).
  - `AppShell.tsx:1000`(컨테이너 `md:flex-row`), `:1009`(ChatPanel), `:1118`(VoicePanel)
  - `VoicePanel.tsx:31` (`md:w-72 md:border-l`, 모바일 하단 `h-52`)
  - 카메라 그리드: `VoiceRoom.tsx:27` (`VoiceParticipants`, `grid-cols-1`), 타일 `VoiceTile.tsx`
- 입장 시 카메라/마이크 OFF: `VoiceRoom.tsx:76` (`audio={false} video={false}`).
- 퇴장 UI: `VoiceControlBar`(채팅 입력창 위 `#vc-controls-slot`에 portal), 사이드바 PhoneOff 아이콘(`ChatSidebar.tsx:331`). **떠 있는 플로팅 컨트롤은 없음.**
- 프리조인 컴포넌트(강의): `apps/web/src/features/video/components/LecturePrejoin.tsx` — 카메라 미리보기 + 마이크 레벨미터 + 기기선택 + 입장버튼. 강의 전용 로직(`mode`, `aiSummaryEnabled`)은 약한 결합이라 일반화 재사용 가능.
- 아바타: `Avatar` 컴포넌트(`components/ui/Avatar.tsx`, `avatarUrl` 있으면 이미지·없으면 이니셜 fallback) 존재. participants API는 이미 `avatarUrl` 반환(`api/v1/voice/[channelId]/participants/route.ts:47`). 사이드바만 raw 이니셜 div 사용(`ChatSidebar.tsx:344-370`), `useVoiceChannel`의 `Participant` 타입에 `avatarUrl` 누락(`useVoiceChannel.ts:22`).

## 설계

### 1. 상태 모델

화상 채널은 **선택(viewing)** 과 **접속(joined)** 두 축을 분리한다.

| 상태 | 의미 |
|------|------|
| viewing | 사이드바에서 그 화상 채널을 선택해 뷰를 보고 있음 (접속 여부 무관) |
| joined | 그 화상 채널의 LiveKit 룸에 실제 접속됨 |

- 채널 클릭 = `viewing`만 세팅(라우팅). **`join()`을 호출하지 않는다.**
- `입장` 버튼 클릭 = `joined`로 전환.
- 사이드바는 두 상태를 구분 표시(예: viewing = 하이라이트, joined = 채널명 옆 연결 인디케이터 + 참여자 목록 펼침).

### 2. 데스크톱 레이아웃

화상 채널을 선택했을 때, **메인 영역 자체가 화상 채널 뷰**가 된다(현재의 우측 패널 구조 폐기).

```
미입장(viewing, !joined):
┌ 사이드바 ┐┌──────── 메인: 프리조인 ────────┐┌─ 채팅 360px ─┐
│         ││  [카메라 미리보기]              ││  메시지        │
│         ││  🎤 마이크 레벨 / 기기 선택     ││  ...           │
│         ││  [ 입장 ]                       ││  [입력창]      │
└─────────┘└────────────────────────────────┘└───────────────┘

입장(joined):
┌ 사이드바 ┐┌──────── 메인: 카메라 그리드 ───┐┌─ 채팅 360px ─┐
│         ││  □ □ □  (2~4열 반응형)          ││  메시지        │
│         ││  □ □ □                          ││  ...           │
│         ││  ── 🎤 📷 🖥 ⚙ [퇴장] ──        ││  [입력창]      │
└─────────┘└────────────────────────────────┘└───────────────┘
```

- 채팅 패널: 고정폭 ~360px, 접기 토글 제공. 채팅을 접으면 카메라 그리드가 전체폭.
- 카메라 그리드: `VoiceTile` 재사용, 단일 컬럼(`grid-cols-1`)을 참여자 수 기반 반응형 다열로 개선.
- 컨트롤바(마이크/카메라/화면공유/설정/퇴장): 카메라 메인 영역 **하단에 배치**. 현재의 `#vc-controls-slot` portal 방식 폐기.

### 3. 입장/퇴장 흐름

- **입장**: 프리조인 `입장` 버튼 → 선택한 기기로 `join()`. `LecturePrejoin`을 일반화해 재사용(강의 전용 prop은 옵셔널화). 프리조인은 `voice` 컨텍스트용 얇은 래퍼로 감싼다.
- **퇴장**: (a) 메인 하단 컨트롤바 퇴장 버튼, (b) 사이드바 PhoneOff 아이콘(유지), (c) 신규 플로팅 컨트롤(아래).
- 채널 클릭 시 자동 `join` 제거: `AppShell.tsx:954`의 `onVoiceJoin`에서 `voice.join` 호출 분리 → 라우팅만.

### 4. 디스코드형 영구 플로팅 컨트롤 (신규)

접속(joined)한 채 **화상 채널이 아닌 다른 채널을 보고 있을 때**, 화면에 작은 플로팅 바를 띄운다.

- 표시: `🔊 #채널명 · 🎤(음소거 토글) · [퇴장]`. 클릭 시 해당 화상 채널 뷰로 복귀.
- 위치: 데스크톱은 하단 모서리(채팅 입력창과 겹치지 않게), 접속 중에만 렌더.
- 목적: "내가 어디에 라이브인지" 경계를 항상 유지(불만 #1 해결).
- 신규 컴포넌트 `FloatingVoiceBar`. `AppShell`에서 `joined && 현재 선택 채널 ≠ 접속 채널`일 때 렌더.

### 5. 모바일

- 메인 = 채팅 전체화면(기존 유지).
- 접속 시 하단에 **슬림 플로팅 바**(연결 표시 + 펼치기 핸들). 펼치면 카메라 그리드 + 컨트롤이 **바텀시트/드로어**로 상승. 기존 `ParticipantsPanel`의 fixed 드로어 패턴(`md:hidden fixed inset-0 z-[80]`) 재사용.
- 프리조인은 모바일에서 풀스크린 시트.
- 데스크톱의 가변그리드/360px 채팅 레이아웃은 `md` 이상에만 적용, 모바일은 위 플로팅 패턴.

### 6. 사이드바 아바타 (req 4)

- `useVoiceChannel`의 `Participant` 타입에 `avatarUrl?: string | null` 추가(`useVoiceChannel.ts:22`). API는 이미 반환하므로 fetch 매핑만 보강.
- `ChatSidebar.tsx:344-370`의 raw 이니셜 div를 `Avatar`(또는 `AvatarWithStatus`) 컴포넌트로 교체. 말하는 중/음소거 표시는 유지.

## 신규 / 변경 컴포넌트

| 구분 | 대상 | 내용 |
|------|------|------|
| 신규 | `FloatingVoiceBar` | 접속 중 다른 채널 볼 때 뜨는 플로팅 컨트롤(데스크톱/모바일) |
| 신규 | `VoiceChannelView`(가칭) | 메인 영역의 화상 채널 뷰(프리조인↔카메라그리드+채팅 360px 구성) |
| 신규 | 프리조인 래퍼 | `LecturePrejoin` 일반화분을 voice용으로 감싼 얇은 래퍼 |
| 변경 | `LecturePrejoin` | 강의 전용 prop 옵셔널화(일반화). 강의 동작 회귀 없음 보장 |
| 변경 | `VoiceRoom`/`VoiceParticipants` | 그리드 다열 반응형, 컨트롤바 위치 메인 하단으로 |
| 변경 | `AppShell` | 채널 클릭 자동 join 제거, 메인에 화상 뷰 마운트, FloatingVoiceBar 렌더 분기 |
| 변경 | `ChatSidebar` | 참여자 아바타 `Avatar`로 교체, viewing/joined 구분 표시 |
| 변경 | `useVoiceChannel` | `Participant.avatarUrl` 추가 |

## 데이터/백엔드 변경

- 없음(아바타는 API가 이미 `avatarUrl` 반환, 마이그레이션 불필요).

## 엣지 케이스

- viewing이지만 미접속 상태에서 채팅은 읽기/쓰기 가능해야 하는가 → **가능**(접속 없이도 채널 채팅 사용).
- 접속 중 그 화상 채널을 다시 선택 → 메인이 카메라 그리드 뷰로 복귀, 플로팅 바 숨김.
- 다른 화상 채널로 이동: 기존 `join`이 이전 채널 leave 처리(`useVoiceChannel.ts:227`) — 단, 이제 자동이 아니라 프리조인 경유.
- 비공개 채널: participants 조회 권한(멤버) 기존 로직 유지.

## 테스트

- 단위: `useVoiceChannel` 채널 클릭이 더는 `join`을 호출하지 않음, `Participant.avatarUrl` 매핑.
- Playwright: 채널 클릭 → 프리조인 표시(자동접속 안 됨) → 입장 → 카메라 그리드 메인+채팅 우측 → 다른 채널 이동 시 플로팅 바 표시 → 퇴장. 모바일 뷰포트에서 플로팅/바텀시트.
- 회귀: 강의(Lecture) 프리조인/입장 동작 불변(일반화 후).

## 구현 시 확인 항목

- `LecturePrejoin` 일반화가 강의 측 회귀를 일으키지 않는지(기존 호출부 prop 점검).
- 컨트롤바 portal(`#vc-controls-slot`) 제거 시 의존하던 다른 위치 없는지 확인.
