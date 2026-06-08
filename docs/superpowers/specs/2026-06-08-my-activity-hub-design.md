# "내 활동(My Activity)" 허브 설계

> Slack식 통합 활동 허브 — 채팅 헤더의 `@`(내 알림)·`스레드` 두 진입점을 **"내 활동"** 한 버튼으로 통합하고,
> 누르면 채팅 영역을 **2-pane(좌: 탭별 목록 / 우: 선택 항목 상세)** 로 전환한다.
> 탭: **전체 / DM / 멘션 / 스레드**. 범위: **현재 클래스 내**.

**작성일**: 2026-06-08
**상태**: 설계 승인됨 (구현 계획 대기)

---

## 1. 목표 (Goal)

현재 흩어진 활동 진입점(멘션 알림함, 스레드 목록, DM)을 슬랙의 "내 활동"처럼 **하나의 2-pane 허브**로 통합한다.
사용자는 한 곳에서 자신과 관련된 모든 활동(전체/DM/멘션/스레드)을 탭으로 보고, 좌측 목록에서 항목을 고르면
우측에 해당 본문·대화·스레드를 인라인으로 확인·응답한다.

**성공 기준**
- 헤더 "내 활동" 버튼 → 2-pane 허브 전환, X로 채널 복귀
- 4개 탭(전체/DM/멘션/스레드) 동작, "읽지 않은 항목" 필터
- 좌측 항목 클릭 → 우측 인라인 상세(스레드=ThreadPanel, DM=대화 임베드, 멘션=맥락+점프)
- 열람 시 읽음 처리 + 헤더 뱃지 즉시 감소
- 모바일: 목록↔상세 푸시 내비
- 적대적 감사 + 운영 런타임 QA 통과

## 2. 범위 (Scope)

**범위 내**
- 현재 클래스(`/c/{classId}`) 내 접근 가능 채널·DM 대상 집계
- 기존 진입점(`@` NotificationInbox, `스레드` ThreadListPanel) **헤더 진입점 제거 후 허브로 통합**(데이터 훅은 이식)
- 신규 백엔드 엔드포인트 **1개**: 참여 스레드 집계

**범위 외 (YAGNI)**
- 크로스클래스(내가 속한 모든 클래스) 통합 — 현재 클래스 내로 한정
- 새 per-항목 읽음 추적 테이블 — 기존 읽음 상태 재사용
- 반응(reaction) 등 알림 외 활동 타입 — 멘션·스레드답글·DM만
- 통합 서버 `/activity` 엔드포인트(접근 2) — 탭별 엔드포인트 + 클라 병합으로 대체

**유지 (변경 없음)**
- 채널 내 메시지 답글 아이콘 → ThreadPanel 드로어
- 답장 인용(reply-quote) 점프 파이프라인(`targetMessageId`/`scrollNonce`)

## 3. 아키텍처

**접근 1 (승인)**: 탭별 엔드포인트 + 전체는 클라이언트 병합. 재사용 극대화, 신규 백엔드 표면 최소(엔드포인트 1개).
런치 규모(클래스 50~100명)에 적합, 리스크 낮음.

```
ChatPanel (헤더에 "내 활동" 버튼; isActivityOpen 시 채팅영역 대체)
└─ ActivityHub (2-pane 셸: activeTab, selectedItem, mobileView)
   ├─ ActivityList (좌측: 탭 + 언리드필터 + 탭별 목록 + 선택)
   │   └─ ActivityItemRow (행: 타입별 변형)
   └─ ActivityDetail (우측 라우터: 타입 → 상세 / 빈상태)
       ├─ ThreadPanel (재사용; 스레드 / 스레드형 멘션)
       ├─ ChatPanel embedded (재사용; DM 대화)
       └─ MentionContextView (신규 경량; 채널 일반 멘션 맥락 + 점프)
```

### 3.1 컴포넌트 (신규)

위치: `apps/web/src/features/chat/components/activity/`

| 파일 | 책임 |
|---|---|
| `ActivityHub.tsx` | 2-pane 셸. 상태: `activeTab`('all'\|'dm'\|'mention'\|'thread'), `selectedItem`, 모바일 `view`('list'\|'detail'). 좌/우 배치, 모바일 푸시내비. props: `classId`, `currentChannelId`, `onClose`. |
| `ActivityList.tsx` | 좌측 pane. 탭 바 + "읽지 않은 항목" 토글 + 탭별 데이터(useActivityFeed) + 행 렌더 + 선택 하이라이트 + "더 보기"(소스별). |
| `ActivityItemRow.tsx` | 단일 행. 아바타, 제목(작성자/상대), 채널 라벨(`# name`), 미리보기, 시간, 언리드 점. `type`별(dm/mention/thread) 변형. |
| `ActivityDetail.tsx` | 우측 pane 라우터. `selectedItem.type` → 적절한 상세 컴포넌트. 미선택 시 빈 상태. |
| `MentionContextView.tsx` | 채널 일반 멘션 상세(경량). `/messages/{id}/context`로 주변 메시지 읽기전용 + "채널에서 보기/답장" 점프 버튼. |
| `useActivityFeed.ts` | 탭별 fetch + 전체 병합/정렬/dedupe + 언리드 필터 + 읽음 처리 호출 + 실시간 갱신 구독. |

### 3.2 재사용

- `ThreadPanel.tsx`: 우측 인라인 임베드(드로어 포지셔닝/백드롭 없이). 이미 `parentMessage`/`fetchedParent` 지원.
- `ChatPanel.tsx` 임베드 모드: DM 상세(강의채팅에서 ChatPanel 임베드한 선례 따름).
- API: `/api/v1/mentions`(크로스채널 멘션), `/api/v1/dm`(DM 목록), `/api/v1/notifications`(스레드답글 알림), `/api/v1/unread`(언리드).
- 훅/이벤트: `useThreadReplyNotifications`, 소켓 리스너, `thread-replied` 커스텀 이벤트.

### 3.3 제거 / 이식

- `ChatPanel` 헤더에서 `@`(NotificationInbox 토글)·`스레드`(ThreadListPanel 토글) 버튼 + 패널 렌더 **제거**.
- `NotificationInbox`의 멘션/스레드답글 fetch·병합 로직 → `useActivityFeed`로 이식(전체·멘션 탭).
- `ThreadListPanel`의 채널 스레드 목록 로직 → 참여 스레드 집계로 대체(스레드 탭). 컴포넌트 자체는 다른 참조 없으면 제거.
- 관련 상태 정리: `isMentionInboxOpen`, `isThreadListOpen` → `isActivityOpen` 단일화.

## 4. 데이터 플로우 · API

### 4.1 신규 엔드포인트

`GET /api/v1/activity/threads?classId={id}&cursor={lastReplyAt}&limit=30`

- 인증 + 현재 클래스 접근 가능 채널 ID 산출(`/api/v1/unread` 패턴: enrollment + `canAccessChannelContent`, 아카이브/숨김 제외).
- **참여 스레드** = 해당 채널들에서 `threadId IS NOT NULL`인 스레드 중,
  내가 **루트 작성자**(root.userId = me)이거나 **답글 작성자**(reply.userId = me)인 것.
- 각 스레드: 루트 메시지 + `replyCount` + `lastReplyAt` + 참여자(아바타 N개) 반환.
- 정렬: `lastReplyAt DESC`, 커서 페이지네이션.
- 구현: 접근 채널 스코프 내에서 (a) 내가 쓴 reply의 distinct `threadId` ∪ (b) 내가 쓴 root message의 id 를 모아, 그 스레드들의 집계를 2단계 쿼리 또는 raw SQL로 산출(클래스 스코프·모달 볼륨이라 비용 제한적).

### 4.2 탭별 로딩 (useActivityFeed)

| 탭 | 소스 |
|---|---|
| 전체(all) | 멘션 + 참여스레드 + DM을 클라에서 시간 desc 병합 |
| DM | `/api/v1/dm` |
| 멘션(mention) | `/api/v1/mentions` |
| 스레드(thread) | `/api/v1/activity/threads`(신규) |

- 스레드답글 알림은 별도 항목이 아니라 **참여 스레드 항목으로 대표**된다(내 스레드에 달린 답글 = 내가 참여자 → 스레드 탭/전체에 그 스레드가 최신순으로 노출). `/notifications`(THREAD_REPLY)는 스레드 항목의 **언리드 판정**에만 사용.
- 전체 페이지네이션: 소스별 "더 보기"(완전 통합 커서 아님 — 런치 규모 충분).
- dedupe: 한 메시지가 멘션이면서 동시에 내가 참여한 스레드의 일부일 수 있어, 전체 탭에선 우선순위(스레드 > 멘션)로 한 항목만 노출.

### 4.3 정규화된 항목 모델 (클라)

```ts
type ActivityItem =
  | { type: 'dm'; channelId; otherUser; lastMessage; lastMessageAt; unread: boolean }
  | { type: 'mention'; refId; channelId; channelName; threadId?; author; content; createdAt; unread: boolean }
  | { type: 'thread'; rootId; channelId; channelName; root; replyCount; lastReplyAt; participants; unread: boolean };
```

### 4.4 실시간

- 기존 소켓 이벤트(`chat:message:received`, `chat:thread:reply`, 멘션) + `thread-replied` 커스텀 이벤트로 목록·뱃지 갱신.
- 허브 열림 중 새 항목 도착 → 해당 탭 목록 prepend / 카운트 증가(낙관적, 재조회로 드리프트 보정).

## 5. 우측 pane 라우팅 + 읽음 처리

### 5.1 라우팅 (ActivityDetail)

| `selectedItem.type` | 우측 |
|---|---|
| `thread` | `<ThreadPanel parentMessageId={rootId} embedded />` |
| `mention` + `threadId` 있음 | 해당 스레드 `ThreadPanel` |
| `mention` (채널 일반) | `MentionContextView`(주변 메시지 읽기전용 + "채널에서 보기/답장" 점프) |
| `dm` | `<ChatPanel channelId={dmChannelId} embedded />` |
| 미선택 | 빈 상태 |

### 5.2 읽음 처리 (열람 = 우측에 열 때)

- 멘션·스레드답글 → 해당 `Notification.isRead=true`(읽음 API 호출).
- DM → 해당 채널 `ChannelReadState.lastReadAt` 갱신(기존 채널 열람 읽음처리 재사용).
- 참여 스레드 언리드 = 그 스레드의 `THREAD_REPLY` 알림 isRead 기준.
- 헤더 "내 활동" 뱃지 = 탭 합산 미읽음. 읽음 처리 시 낙관적 즉시 감소 + 서버 재조회 보정.

## 6. 모바일

- 2-pane 불가 → **단일 컬럼 푸시 내비**.
- 상단 탭 + 목록 풀스크린 → 항목 탭 시 상세 풀스크린 슬라이드인.
- **뒤로가기**로 목록 복귀(`pushBackHandler` 등 기존 모바일 브리지 재사용; 안드로이드 백버튼·iOS 제스처 일관).
- 헤더 "내 활동" 버튼 동일.

## 7. 엣지 케이스 / 에러 처리

- 탭별 빈 상태 + 우측 빈 상태 문구.
- 권한: `canAccessChannelContent` 재사용 — 접근 불가 채널 항목 제외.
- 아카이브/숨김 채널 제외(기존 규칙과 일관).
- DM의 `classId`(첫 enrollment) 기준 현재 클래스 스코프 — 크로스클래스 DM 노출 주의(현재 클래스 DM만).
- 삭제된 루트 메시지의 스레드 / 삭제된 멘션 메시지 → graceful(자리표시 또는 목록 제외).
- 차단 사용자 항목 → 기존 차단 규칙대로 숨김(blockStore).
- 로딩/네트워크 실패 → 탭별 재시도 UI(기존 fetchError 패턴).

## 8. 테스트 전략

- **유닛(순수 함수)**: 전체 병합·정렬·dedupe(`(type,refId)`), 언리드 필터, 항목타입→우측 라우팅 결정, ActivityItem 정규화.
- **API**: `/api/v1/activity/threads` — 참여자 스코핑(루트∪답글), 클래스 스코프, 권한(접근 채널만), 페이지네이션 커서, 아카이브 제외.
- **컴포넌트**: 탭 전환, 항목 선택→우측 렌더, 언리드 필터 토글, 읽음 낙관 갱신·뱃지 감소.
- **E2E(Playwright)**: 허브 열기 → 탭 전환 → 스레드 클릭(ThreadPanel) → DM 클릭(대화) → 멘션 점프 → 읽음 처리 → 모바일 푸시내비.
- **적대적 감사**(독립 리뷰어) + **운영 런타임 QA**(chrome-devtools, cls-backend-5).

## 9. 파일 영향 요약

**신규**
- `apps/web/src/features/chat/components/activity/ActivityHub.tsx`
- `.../activity/ActivityList.tsx`
- `.../activity/ActivityItemRow.tsx`
- `.../activity/ActivityDetail.tsx`
- `.../activity/MentionContextView.tsx`
- `apps/web/src/features/chat/hooks/useActivityFeed.ts`
- `apps/web/src/features/chat/lib/activity.ts`(순수 병합/정규화/라우팅 함수 + 유닛테스트)
- `apps/web/src/app/api/v1/activity/threads/route.ts`

**수정**
- `apps/web/src/features/chat/components/ChatPanel.tsx`(헤더 버튼 통합, 허브 토글, 기존 패널/상태 제거)
- `ThreadPanel.tsx`(임베드 변형 보강 — 필요 시)
- `ChatPanel.tsx` 임베드 모드(DM 상세 — 기존 임베드 경로 활용)

**제거(이식 후)**
- 헤더의 `NotificationInbox`·`ThreadListPanel` 진입점(컴포넌트는 참조 없으면 삭제)

## 10. 미해결 / 구현 시 결정

- `ThreadPanel`/`ChatPanel` 임베드 변형이 추가 prop만으로 가능한지(드로어 전용 가정 제거) — 구현 1단계에서 확인.
- 전체 탭 "더 보기"의 소스별 커서 UX 디테일(섞인 목록에서 어느 소스를 더 불러올지) — 단순히 가장 오래된 항목 소스부터 확장.
- `/activity/threads` 참여 스레드 쿼리의 Prisma 표현(2단계 vs raw SQL) — 인덱스(`channelId, deletedAt, threadId, createdAt`)와 함께 성능 측정.

## 11. 알려진 한계 (v1)

- 멘션은 항목별 읽음 상태가 없음: 뱃지 합산은 읽음 상태를 반영한 `/unread` 기준이지만, 멘션 목록(LIST) 행은 항상 미읽음 점을 표시하며 항목 단위로 해소할 수 없음.
- 뱃지가 멘션이면서 동시에 스레드 답글인 답글을 중복 집계할 수 있음(멘션 미읽음 + 스레드 미읽음 양쪽에 합산).
