# 채널 쓰레드 목록 패널 + 멘션→쓰레드 네비게이션 설계

- 날짜: 2026-06-01
- 상태: 승인됨 (브레인스토밍 완료)
- 이슈: Notion TASK-6081 「[캠프파이어] 쓰레드만 따로 모아볼 수 있는 목록 추가 요청」
- 범위: (A) 채널별 쓰레드 목록 우측 패널, (B) 멘션 클릭 시 쓰레드 답글이 본문에 잘못 표시되던 버그 수정

## 배경

클래스챗(Discord/Slack형)에 채널별 **쓰레드(답글이 달린 부모 메시지) 목록**을 모아보는 구좌가 없다. 이슈는 "각 채널별 쓰레드 목록"을 요청하며, 더불어 "멘션 목록에서 쓰레드 안에서 멘션된 메시지를 클릭하면 쓰레드가 아니라 본문(메인 채널)에 표시되는 현상"도 함께 해결되길 기대한다.

기존 인프라가 충분하다: `Message.threadId`(부모 id) + `replies` 관계, `ThreadPanel`(쓰레드 열기/답글 조회/실시간 `thread-replied`), 우측 패널 공용 셸 `RightSidebarShell`(고정 메시지·내 알림 패널이 사용). **신규 Prisma 마이그레이션·신규 Socket.io 이벤트 불필요** → Review Gate 아님.

## 결정 사항 (브레인스토밍)

1. **목록 범위**: 채널 전체 쓰레드(답글 1개 이상인 모든 부모 메시지). 본인 참여분 한정 아님.
2. **정렬**: 최근 답글순(가장 최근 답글이 달린 쓰레드가 위).
3. **미읽음 표시 포함**: 기존 thread-reply 알림 데이터 재활용. 미읽음 thread-reply 알림이 있는 쓰레드에 점 표시(=참여 중인 쓰레드의 새 답글). 한 번도 참여 안 한 쓰레드는 미읽음 미표시(새 읽음추적 인프라 도입 안 함).
4. **개수**: 최근 50개 캡(무한스크롤 비범위).

## Part A — 채널 쓰레드 목록

### A1. API `GET /api/v1/channels/[channelId]/threads` (읽기 전용)

- 권한: 채널 콘텐츠 접근(`canAccessChannelContent` 등 채널 메시지 조회와 동일 가드).
- 집계·정렬(Prisma, 스키마 변경 없음):
  ```ts
  // 1) 답글을 부모(threadId)별로 묶어 최근 답글순 정렬 + 답글 수
  const groups = await prisma.message.groupBy({
    by: ['threadId'],
    where: { channelId, threadId: { not: null }, deletedAt: null },
    _max: { createdAt: true },
    _count: { _all: true },
    orderBy: { _max: { createdAt: 'desc' } },
    take: 50,
  });
  const parentIds = groups.map((g) => g.threadId!).filter(Boolean);
  // 2) 부모 메시지(작성자·내용) 일괄 조회 (삭제된 부모는 제외)
  const parents = await prisma.message.findMany({
    where: { id: { in: parentIds }, deletedAt: null },
    select: { id: true, content: true, createdAt: true, user: { select: { id: true, name: true, avatarUrl: true } } },
  });
  // 3) groups 순서대로 머지 (parent 없으면 = 부모 삭제됨 → 제외)
  ```
- 응답: `{ data: { threads: ThreadListItem[] } }`,
  `ThreadListItem = { id, content, author: { id, name, avatarUrl }, replyCount, lastReplyAt, createdAt }` (`id`=부모 메시지 id, `replyCount`=`_count._all`, `lastReplyAt`=`_max.createdAt`).
- 정렬·머지 로직은 순수 함수 `buildThreadList(groups, parents)`로 분리해 단위 테스트.

### A2. `ThreadListPanel` (apps/web/src/features/chat/components)

- `RightSidebarShell`(icon `MessagesSquare`, title "쓰레드", count=목록 길이, onClose) — `PinPanel`과 동형 구조.
- Row(클릭 가능):
  - 작성자 아바타(`Avatar`) + 이름(orange) + 마지막 답글 상대시각(우측 정렬).
  - 부모 메시지 미리보기: `MarkdownContent`(혹은 평문 클램프) 1~2줄.
  - 하단: `답글 {replyCount}` + **미읽음 점**(주황, A3 조건).
  - 클릭 → 부모 메시지로 `onOpenThread(parent)` 호출 후 패널 닫힘.
- 로딩 스켈레톤·빈 상태("아직 쓰레드가 없습니다") — 핀 패널 패턴 재사용.
- 소켓 `thread-replied`(window CustomEvent, 채널 일치) 수신 시 목록 refetch(핀 패널의 `pin-changed` 패턴 미러).

### A3. 미읽음 판정

- 기존 `useThreadReplyNotifications`가 제공하는 미읽음 알림 목록에서 `parentMessageId` 집합을 만들어, 그 집합에 속한 `ThreadListItem.id`에 점 표시.
- 순수 매핑(`unreadParentIds: Set<string>`) — `ThreadListPanel`에 prop으로 주입(테스트 용이).

### A4. `ChatPanel` 통합

- state `isThreadListOpen` 추가. 헤더 토글 버튼(아이콘 `MessagesSquare`, 고정 메시지·알림 버튼 옆) — 열 때 다른 우측 패널(`isPinPanelOpen`·`isMentionInboxOpen`·`isMemberPanelOpen`·`threadMessage`) 닫기(기존 상호배제 패턴).
- `ThreadListPanel` 렌더: `onOpenThread={handleOpenThread}` 연결, `unreadParentIds` 주입.
- 쓰레드 패널(`threadMessage`)과 쓰레드 목록은 공존 가능하나, 목록에서 열면 목록 닫고 쓰레드 열기(단일 우측 슬롯 패턴 유지).

## Part B — 멘션→쓰레드 네비게이션 버그 수정

근본 원인 체인: ① mentions API가 멘션에 부모 id 미제공 → ② `NotificationInbox`가 멘션 클릭 시 `parentMessageId` 미전달 → ③ 도착 후 쓰레드 자동 열기/스크롤 로직 부재. 세 곳을 함께 고친다.

### B1. `/api/v1/mentions` route

- 사용자·그룹 멘션 DTO에 `threadId: string | null`(메시지의 `threadId`) 추가. 메시지 조회 select에 `threadId` 포함.

### B2. `NotificationInbox`

- `MentionItem`에 `threadId?: string | null` 추가.
- 멘션 클릭 핸들러: `onNavigate(m.channelId, m.id, m.threadId ?? undefined)` — 스레드 알림(thread item)과 동일하게 부모 id 전달.

### B3. 네비게이션 핸들러(AppShell → ChatPanel → ThreadPanel)

- `onNavigate(channelId, messageId, parentMessageId?)` 수신 시:
  - 채널로 이동(기존 동작).
  - `parentMessageId`가 있으면: 해당 채널 마운트 후 `ThreadPanel`을 `parentMessageId`로 열고, 그 안에서 `messageId`(답글) 위치로 스크롤·하이라이트.
- 구현 경로: AppShell이 네비 시 보유한 "pending thread open" 상태(`{ channelId, parentMessageId, replyId }`)를 `ChatPanel`에 prop으로 내려, ChatPanel이 채널 일치 시 `handleOpenThread(parentById)` + `ThreadPanel`에 `highlightReplyId` 전달. parent 메시지 객체가 없으면 id 기반으로 ThreadPanel이 부모를 조회(또는 `/api/v1/messages/{id}` 단건 조회)해서 헤더 렌더.
  - `ThreadPanel`에 `highlightReplyId?: string` prop 추가: 답글 목록 로드 후 해당 답글로 스크롤 + 일시 하이라이트(메인 `MessageList`의 targetMessageId 하이라이트 패턴 재사용).
- 부수효과: 현재 동작하지 않던 **쓰레드 답글 알림(thread notification) 클릭→쓰레드 자동 열기**도 같은 경로로 정상화.

## 데이터 흐름

- 목록 열기: 헤더 토글 → `ThreadListPanel` fetch(`GET …/threads`) → row 클릭 → `handleOpenThread(parent)` → `ThreadPanel` 오픈.
- 멘션 네비: 내 알림 멘션 클릭 → `onNavigate(ch, replyId, parentId)` → 채널 이동 + 쓰레드 열기 + 답글 하이라이트.
- 실시간: 새 답글 시 기존 `thread-replied` 이벤트가 ThreadListPanel(열려 있으면) refetch 트리거. 미읽음 점은 `useThreadReplyNotifications` 갱신에 따라 반영.

## 권한 / 엣지

- 비공개 채널: threads API도 메시지 조회와 동일 접근 가드. 미접근 시 403.
- 부모 메시지 삭제됨(답글만 남음): 부모 조회 단계에서 제외(목록 미표시).
- 답글 0개: 목록 비대상(`replies some`만).
- 멘션이 쓰레드 답글이 아닌 일반 메시지: `threadId=null` → 기존 동작(본문 스크롤) 유지.
- 멘션 대상 답글이 삭제됨: 쓰레드는 열되 하이라이트 대상 없음 → 스크롤 생략(에러 없이).

## 테스트

- 단위: `buildThreadList`(정렬·답글수·부모삭제 제외), 미읽음 parentId 매핑.
- API: threads(권한 403 / 정렬 최근답글순 / replyCount / 빈 채널 빈 배열 / 부모삭제 제외), mentions(DTO에 threadId 노출, 일반 메시지 null).
- 컴포넌트: `ThreadListPanel`(목록 렌더·미읽음 점·빈 상태·로딩·클릭→onOpenThread 호출), `NotificationInbox`(멘션 클릭이 parentMessageId 전달, 일반 멘션은 undefined).
- (선택) Playwright: 내 알림에서 쓰레드 답글 멘션 클릭 → 쓰레드 열림 + 답글 하이라이트.

## 비범위 (Out of scope)

- 채널 넘어선 전역 쓰레드 뷰, 쓰레드 검색·필터·정렬 옵션, 무한스크롤(50개 캡).
- 한 번도 참여하지 않은 쓰레드의 미읽음 추적(별도 read-state 인프라).
- 신규 Socket 이벤트(기존 thread-replied 재사용).

## Review Gate 항목

- 없음. Prisma 마이그레이션·Socket.io room/event·LiveKit·NextAuth core 미수정. 신규 read-only API + UI + 기존 mentions API 필드 추가만.
