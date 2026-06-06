# 강의 중 채팅 (Lecture Chat) — 설계

> 작성일: 2026-06-06 · 상태: 설계 확정(구현 계획 대기)

## 목표

강의(Lecture)에 입장한 상태에서도 텍스트 채팅을 지원한다. 클래스마다 **강의 전용 채널** 1개를 두고, 강의 화면에서 **데스크톱은 우측 패널 / 모바일은 토글 바텀시트**로 채팅을 노출한다. 기존 메시지 컴포넌트(`MessageList`/`ChatInput`)를 재사용한다.

## 배경 / 현재 구조 (조사 결과)

- **강의는 채널이 아니다.** 클래스당 단일 LiveKit 룸(`class-{classId}`)이며 `Class.lectureOpen`으로 개폐, `'video'` 탭의 `VideoRoom`이 렌더한다(`apps/web/src/features/video/components/VideoRoom.tsx`). 현재 강의 화면엔 `ParticipantsPanel`만 있고 채팅이 없다.
- 화상 "채널"(강의실/스터디룸 등)에서 보이는 "채팅 메인 + 우측 패널"은 컴포넌트 임베드가 아니라 **화상채널이 실제 채널이라 `ChatPanel`(메인) + `VoicePanel`(우측)이 나란히 떠서** 생기는 부수효과다. 강의는 채널이 아니므로 이 패턴을 그대로 쓸 수 없다 → 강의 화면에 채팅 컴포넌트를 **임베드**한다.
- `ChannelType` enum: `TEXT / ANNOUNCEMENT / DM / VOICE` (`prisma/schema.prisma`). LECTURE 없음.
- 클래스 생성 시 기본 채널 3개(일반/공지/질문) 시드(`apps/admin/.../admin/classes/route.ts`). 기존 클래스 다수 존재.
- `MessageList`/`ChatInput`/`useMessages(channelId, socket, user)`는 channelId 기반으로 재사용 가능.
- AppShell은 `activeTab==='chat'`일 때만 `ChatPanel`을 마운트, `'video'`(강의)일 땐 언마운트.

## 핵심 결정 (확정)

| 항목 | 결정 |
|---|---|
| 채널 성격 | 클래스당 `LECTURE` 타입 전용 채널 1개, **일반 사이드바에서 숨김** |
| 노출 | 데스크톱 = 강의 화면 우측 패널(토글), 모바일 = 채팅 버튼 → `MobileBottomSheet`(#229 재사용) |
| 알림/안읽음 | **없음(라이브형)** — unread 배지·푸시·멘션 fanout 억제 |
| 생성 | 강의 화면(랜딩) 진입 시 **lazy get-or-create**(lectureOpen 비의존, 백필 불필요) |
| 수명 | **강의 미개시(닫힘) 상태에서도 채팅 접근 가능** — 강의 랜딩(prejoin)을 상시 진입 가능하게 하고, 채팅 패널을 랜딩/입장 양쪽에 노출. 입장(LiveKit)만 lectureOpen 게이팅 |

## 설계

### 1. 데이터 모델
- `ChannelType`에 `LECTURE` 추가 — **additive enum 마이그레이션**(무중단).
- 강의 채널 레코드: `{ classId, type: LECTURE, name: '강의 채팅', isPrivate: false }`. 클래스당 1개.
- **동시 개시 레이스 방지**: get-or-create를 트랜잭션으로, `(classId)` where `type=LECTURE` 유일성 보장. Prisma 부분 유니크 인덱스 미지원이므로 (a) 트랜잭션 내 findFirst→create + 유니크 위반 catch 후 재조회, 또는 (b) 마이그레이션에서 partial unique index(`CREATE UNIQUE INDEX ... WHERE type='LECTURE'`) 추가 중 택1. 구현 계획에서 확정.

### 2. 생성·수명 (lazy)
- **생성 지점 = 신규 전용 엔드포인트** `GET /api/v1/classes/{classId}/lecture/chat-channel` (가칭). 강의 화면 진입 시 클라이언트가 호출 → 강의 채널 **idempotent get-or-create** 후 `{ channelId }` 반환.
  - ⚠️ **LiveKit 토큰 라우트(`/api/livekit/token`)는 Review Gate 금지 영역**이라 그 라우트는 수정하지 않는다. 별도 엔드포인트로 분리해 게이트 영역을 건드리지 않는다.
  - get-or-create는 **`lectureOpen`에 의존하지 않는다**(클래스 수강 게이트만). 강의가 닫혀 있어도 랜딩에서 채팅을 쓸 수 있어야 하므로.
- 클라이언트는 받은 `channelId`를 강의 랜딩/입장 뷰에 전달, `LectureChatPanel`이 사용.

### 2-1. 강의 미개시(닫힘) 중 채팅 접근 — 랜딩 상시 진입
현재: 닫힘 상태에서 학생은 사이드바 강의 버튼이 disabled(준비 중)라 `/c/{classId}/video` 진입 자체가 막히고, `VideoPanel`은 "강의가 아직 시작되지 않았습니다" 차단 화면만 보여준다(`VideoPanel.tsx:157-164`). 채팅은 강의 중이 아니어도 접근 가능해야 하므로 다음을 수정한다:

- **사이드바(`LectureEntry.tsx`)**: 강의 버튼을 **닫힘 상태에서도 클릭 가능**하게 해 `/video`로 진입 허용(LIVE/준비 중 상태 표시는 유지).
- **`VideoPanel.tsx`**: 학생+닫힘일 때 차단 화면 대신 **prejoin 랜딩(카메라/마이크 설정)** 을 보여주되 **입장 버튼은 비활성 + 안내**("모더레이터가 열면 입장 가능"). `useLectureStatus(classId)`가 반응형이라 모더레이터가 열면 입장 버튼이 **자동 활성화**된다.
- **`LecturePrejoin.tsx`**: 입장 버튼 게이팅용 prop 추가(예: `canJoin`/`disabledReason`). prejoin은 로컬 미디어 프리뷰라 LiveKit 토큰이 불필요 → 닫힘 중 진입해도 **토큰/연결 시도 없음(403 회피)**. 입장(`onJoin`→`onConnect`→토큰)은 열림일 때만 발생.
- **채팅 패널은 랜딩·입장 양쪽 레이아웃에 상시 노출** → 강의 개폐와 무관하게 채팅 접근. 모더레이터의 '강의 열기' 랜딩에도 동일하게 노출(일관).
- 강의 닫힘 상태에선 강의 화면 자체가 "준비 중"이므로 채팅도 미표시.

### 3. 백엔드
- **사이드바 숨김**: GET `/api/v1/classes/{classId}/channels`에서 `type ∉ {DM, VOICE, LECTURE}` 필터(기존 필터에 LECTURE 추가).
- **접근권한**: public(`isPrivate=false`)이므로 클래스 수강 게이트만 적용. 메시지 라우트의 기존 enrollment/`isDmParticipant` 분기 그대로 사용(신규 라우트 불필요). 단 LECTURE는 DM 아님 → 표준 클래스-스코프 게이트.
- **알림 억제**: 메시지 POST에서 채널 `type==LECTURE`이면 멘션 fanout/푸시 스킵. 숨김 채널이라 unread 배지는 자연히 미노출(필요 시 unread 집계에서도 LECTURE 제외 명시).

### 4. 프론트엔드
- 신규 `LectureChatPanel`(features/video 또는 features/chat): props `{ channelId, classId, socket, currentUser... }`. 내부에서 `useMessages(channelId, socket, user)` 1개 인스턴스 + `MessageList` + `ChatInput` + 헤더("강의 채팅") 렌더.
- `VideoRoom`(또는 `VideoPanel`) 레이아웃에 슬롯 추가:
  - **데스크톱(md↑)**: 우측 고정 패널(토글 버튼으로 표시/숨김). `ParticipantsPanel`와 동일 배치 컨셉.
  - **모바일**: 헤더/컨트롤바에 채팅 버튼 → `MobileBottomSheet`로 채팅 시트 표시.
- 강의 채널 id는 강의 입장 응답에서 받아 prop으로 전달.

### 5. 소켓 (이중 조인 없음)
- 강의는 `'video'` 탭 → 메인 `ChatPanel`(및 그 `useMessages`)은 언마운트 상태. 강의 중엔 `LectureChatPanel`의 `useMessages` **하나만** 활성 → 채널 메시지 룸 이중 조인 없음.
- LiveKit 강의 룸은 socket.io 채팅 룸과 별개 → 충돌 없음. 강의 입장 시 채널 룸 join, 퇴장(언마운트) 시 leave 정상.

### 6. 테스트
- get-or-create: 없으면 생성, 있으면 재사용, 동시호출 1개만.
- 사이드바 채널 목록이 LECTURE 제외.
- 메시지 POST가 LECTURE 채널에서 fanout/푸시 스킵.
- unread 집계에서 LECTURE 제외(해당 시).
- `LectureChatPanel`이 주어진 channelId로 `MessageList`+`ChatInput` 렌더.
- 모바일 시트 토글(열림/닫힘) 동작.
- 닫힘 상태 학생: 랜딩+채팅 접근 가능 & 입장 버튼 비활성(안내), `lectureOpen` true 전환 시 입장 버튼 활성.
- get-or-create가 `lectureOpen=false`에서도 채널 반환(닫힘 중 채팅 가능).

## 리스크 & 완화

| 리스크 | 완화 |
|---|---|
| **enum 마이그레이션 = Review Gate** | `ChannelType`에 `LECTURE` 추가는 **Prisma migrations(금지/Review Gate 영역)**라 적용 전 **오너 승인(ESCALATION) 필요**. additive라 무중단·롤백 안전하지만 게이트 절차는 밟아야 함. partial unique index도 동일 |
| 동시 강의 개시 레이스(채널 중복) | 트랜잭션 get-or-create + partial unique index. **이 partial unique index(`channels_class_id_lecture_key`, `WHERE type='LECTURE'`)는 raw SQL 마이그레이션이며 `schema.prisma`에 표현되지 않음(Prisma DSL 부분 유니크 미지원). 알려진 Prisma drift로 허용 — 향후 `migrate dev`가 이 인덱스를 drop하지 않도록 주의.** |
| 모바일 추가 공수(시트) | 검증된 `MobileBottomSheet`(#229) 재사용 |
| 랜딩 상시 진입으로 닫힘 중 LiveKit 연결 시도 우려 | prejoin은 로컬 미디어만 → 입장 버튼(토큰/연결)은 lectureOpen일 때만 활성. 닫힘 중 토큰 403 미발생 |
| 학생이 닫힘 강의 랜딩에 머무름(이전엔 차단) | 입장 버튼 비활성 + 안내로 상태 명확. 강의 열리면 자동 활성(useLectureStatus 반응형) |
| 고볼륨 강의 채팅 소켓 트래픽 | 알림 fanout 스킵으로 일부 완화. 필요 시 후속 rate-limit |
| 권한 누락 라우트 | 신규 메시지 라우트 없이 기존 채널 메시지 경로 재사용(크로스클래스 DM 403 류 회귀 방지) |

## 범위 밖 (후속 후보)
- 강의 채팅 모더레이션(고정/삭제 UI), 파일 첨부 정책
- @멘션 알림(라이브형이라 v1 제외)

---

# 리워크 v2 — 채팅 패널 위치/연속성/컨트롤 (2026-06-06)

PR #239(prod 배포 완료) 이후 오너 피드백으로 강의 채팅 UI를 재설계한다. **프론트엔드 전용**(백엔드·채널·마이그레이션 무변경). 채널·소켓·`embedded` ChatPanel·get-or-create는 그대로 재사용.

## 변경 요구사항 (오너)
1. **너비**: 화상 채널 채팅과 동일 너비 — `md:w-[360px]`(`VoiceChannelView`). 기존 `md:w-80`(320px) 교체.
2. **헤더 + 닫기**: 패널 헤더에 제목("강의 채팅")과 X 버튼, 닫을 수 있어야 함.
3. **참가자 패널과 같은 영역 점유**: 채팅은 강의의 '참가자 패널'과 같은 우측 영역(데스크톱 우측 컬럼 / 모바일 우측 85vw 오버레이)에 표시. 한 번에 하나만(상호 배타).
4. **입장 시 기본 열림 패널은 채팅**: 강의 입장(connected) 시 기본으로 열리는 패널이 참가자 패널이 아니라 **채팅**. 참가자 패널 기본값 false로.
5. **컨트롤바 토글**: 채팅 열기/닫기 버튼을 하단 컨트롤 바(마이크/카메라/공유 바)에 배치. 모바일에서 깨지지 않게.
6. **랜딩 ↔ 입장 연속성**: 강의 랜딩(prejoin)에서 보이는 채팅창이 입장 후에도 **동일하게** 보임. 랜딩에도 X 버튼 존재, 랜딩의 '강의 참여' 버튼 옆에 '채팅 열기/닫기' 버튼.

## 설계

### 상태 소유 — `chatOpen`을 `VideoPanel`로 승격
- `VideoPanel`이 `chatOpen` state 소유. 초기값: 데스크톱(`matchMedia('(min-width:768px)')`) `true`, 모바일 `false`. (참가자 패널이 쓰던 기본열림 슬롯을 채팅이 인수.)
- `withChat(main)` 래퍼는 **모든 분기(prejoin·open·connected)에서 동일 구조로 유지** → React 재조정이 채팅 인스턴스를 언마운트하지 않아 **랜딩→입장 연속성** 확보. 채널/스크롤/소켓 구독 보존을 위해 닫힘은 **언마운트가 아닌 CSS 숨김(`hidden`)**.

### 채팅 패널 — `LectureChatDock` 재작성 (`ParticipantsPanel` 패턴 차용)
- props: `{ classId, socket, currentClassRole, open, onClose }`.
- channelId fetch 로직 유지(`GET /api/v1/classes/{classId}/lecture/chat-channel`). channelId 없으면 `null` 렌더.
- 마크업(ParticipantsPanel 동형):
  - 모바일 backdrop: `open`일 때만 `md:hidden fixed inset-0 z-[80] bg-black/50`, 클릭 시 `onClose`.
  - `<aside>`: 모바일 우측 오버레이(`fixed inset-y-0 right-0 z-[81] w-[85vw] max-w-sm` + safe-area pt/pb) / 데스크톱 인플로우 컬럼(`md:relative md:w-[360px] md:shrink-0 md:z-auto md:inset-auto md:pt-0 md:pb-0`). 공통 `flex flex-col bg-surface-panel border-l border-border-strong h-full`.
  - 닫힘: `open`이 false면 className에 `hidden` 추가(display:none → 마운트 유지, 폭 0).
  - 헤더: `flex items-center justify-between border-b border-border-strong px-4 py-3`, 좌측 `강의 채팅`, 우측 X 버튼(`aria-label="채팅 닫기"`, `onClick={onClose}`) — ParticipantsPanel 헤더와 동일 스타일.
  - 본문: `flex-1 min-h-0`에 `<ChatPanel embedded channelId channelName="강의 채팅" classId classRole={currentClassRole} socket />`.
- **`MobileBottomSheet`·`useIsDesktop`·플로팅 버튼 제거**(모바일도 우측 오버레이로 통일 — 참가자 패널과 동일 영역).

### `LecturePrejoin` — 채팅 토글 버튼
- props 추가: `chatOpen?: boolean`, `onToggleChat?: () => void`.
- '강의 참여' 버튼을 `flex items-center gap-2` 행으로 감싸고, 옆에 보조 버튼 추가: 라벨 `chatOpen ? '채팅 닫기' : '채팅 열기'`, `onClick={onToggleChat}`, 보조 스타일(`border`/`bg-surface`, 주황 아님). `onToggleChat` 없으면 버튼 미렌더.

### `VideoRoom` — 컨트롤바 채팅 토글 + 한 번에 하나
- `VideoRoom`/`FullRoomBody`에 props 추가: `chatOpen?: boolean`, `onToggleChat?: () => void`(= `VideoPanel`의 토글). `participantsOpen` 초기값 `false`(matchMedia 제거 — 채팅이 기본 열림).
- 상호 배타 조정(`FullRoomBody`):
  - 참가자 토글: 열 때 채팅 닫기 — `() => setParticipantsOpen(v => { const n=!v; if(n) onCloseChat(); return n; })`. (`onCloseChat`는 `VideoPanel`이 `setChatOpen(false)`로 주입, 또는 `onToggleChat`과 별도 `onCloseChat` prop.)
  - 채팅 토글: 열 때 참가자 닫기 — 컨트롤바 버튼 `onClick`에서 `setParticipantsOpen(false)` 후 `onToggleChat()`.
- 컨트롤바 버튼: '손 들기' 버튼 옆에 전용 아이콘 버튼(`MessageSquare`), hand 버튼과 동일 패턴(`h-11 w-11 sm:h-auto` 모바일 아이콘 / `lg:inline` 라벨), `active` = `chatOpen`. 모바일 폭 안전(아이콘 only).

### 레이아웃 관계(투명한 트레이드오프)
- 채팅 패널은 `VideoPanel`의 `withChat`(VideoRoom 컨테이너의 형제, 우측 풀하이트 컬럼)에서 렌더 → **연속성**.
- 참가자 패널은 `VideoRoom` 내부 grid-row(컨트롤바 위)에서 렌더(LiveKit 컨텍스트 필수: `useParticipants`/`useLocalParticipant`).
- 둘은 **다른 레이어**지만 **한 번에 하나만** 열려 같은 "우측 영역" 경험 제공. 채팅은 컨트롤바 높이까지 풀하이트, 참가자는 grid-row까지 — 동시 노출이 없으므로 사용자에겐 동일 영역으로 보임(허용된 차이).

## 영향 파일
- `apps/web/src/features/video/components/LectureChatDock.tsx` — 재작성(props·마크업).
- `apps/web/src/features/video/components/VideoPanel.tsx` — `chatOpen` state, `withChat`에 open/onClose 전달, VideoRoom·LecturePrejoin에 토글 prop 전달.
- `apps/web/src/features/video/components/VideoRoom.tsx` — `chatOpen`/`onToggleChat` prop 관통, `participantsOpen` 기본 false, 상호 배타, 컨트롤바 채팅 버튼.
- `apps/web/src/features/video/components/LecturePrejoin.tsx` — 채팅 토글 버튼.

## 범위 밖(불변)
- 백엔드/채널/소켓/마이그레이션/`embedded` ChatPanel 내부.
