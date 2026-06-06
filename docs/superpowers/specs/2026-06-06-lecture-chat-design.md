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
