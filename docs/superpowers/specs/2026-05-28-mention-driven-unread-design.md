# 멘션 기반 사이드바 안읽음 (1급 @user 멘션 + 카운트 분리)

**날짜**: 2026-05-28
**상태**: 설계 검토 중 (오너 승인 대기)
**분해**: PR1 = 1급 @user 멘션 신설 · PR2 = 사이드바 카운트 멘션 전용화

## 배경 / 목표

현재 좌측 사이드바 채널은 새 메시지가 오면 **흰색/볼드 하이라이트 + 빨강 카운트 배지**가 모두 올라간다. 슬랙/디스코드처럼:

- **흰색/볼드 하이라이트**: 안읽은 메시지가 하나라도 있으면 유지(현행).
- **빨강 카운트 배지**: **내가 멘션됐을 때만** 증가. 멘션 = 내가 속한 그룹(@@slug) · @all · 나에 대한 직접 @user 멘션.
- **DM**: 1:1이라 항상 카운트(매 메시지).

카운트 관련 과거 버그가 많았으므로 **버그 안전성**을 최우선으로 설계한다.

## 현재 구조 (요약)

- 안읽음/카운트/볼드가 **단일 값**: `/api/v1/unread`가 `lastReadAt` 이후 메시지 수를 반환, 클라 `useUnreadCounts`가 `chat:message:received`마다 무조건 +1, 사이드바는 `unread>0` 하나로 볼드+배지 동시 결정.
- 멘션 실태:
  - **@@그룹슬러그**: 서버가 파싱·검증·`Message.mentions` 저장·`GROUP_MENTION` 알림 팬아웃. (권위 있음)
  - **@all**: 서버 정규식 감지·채널 가시 전원 `GROUP_MENTION` 팬아웃. (권위 있음)
  - **@user 직접 멘션**: ❌ 미구현 — 본문 색만 입혀 렌더, 해석·저장·팬아웃 없음. 자동완성 picker 없음. (브라우저 알림만 `content.includes("@이름")` 문자열 매칭 — 버그 취약)
- 알림은 안읽음과 별개 시스템(`Notification` 테이블, type `THREAD_REPLY | GROUP_MENTION`). 스레드 답글은 이미 알림 기반 **주황 점**으로 사이드바에 별도 표시(카운트 무관) — "알림 기반 사이드바 신호" 선례.

## 핵심 설계 결정

1. **카운트는 권위 있는 서버 멘션 신호로만 구동**(클라 이름 문자열 매칭 금지). → 과거 버그류 차단.
2. **@user 멘션은 userId 기반 안정 토큰**으로 1급 구현. 이름이 아니라 id로 해석 → 동명이인·이름변경·공백 무관.
3. **읽음 진실원천 = `lastReadAt` 하나**. `hasUnread`와 `mentionCount` 모두 lastReadAt 기준으로 파생. `notification.isRead`와 이중관리하지 않는다(드리프트 차단).
4. **2개 PR 순차**: PR1으로 @user 멘션(권위 신호)을 확보한 뒤 PR2에서 카운트를 분리.

---

## PR1 — 1급 @user 멘션 신설

> **조사 결과 정정 (2026-05-28)**: @user 자동완성 UI는 **이미 존재**한다(`ChatInput`의 TipTap `@tiptap/extension-mention`, 후보는 `users/search`). 멘션 노드는 선택 시 `{ id: userId, label: name }`를 갖지만 `tiptap-to-markdown`이 `@label`(이름)만 직렬화해 **userId가 서버로 전달되지 않는다**. 또한 REST 메시지 경로(`POST /channels/:id/messages`, 첨부·오프라인용)는 그룹 포함 **어떤 멘션 팬아웃도 하지 않는다**(소켓 경로 전용이 기존 동작).
> 따라서 PR1은 "자동완성 신설"이 아니라: **(a) 전송 시 에디터 JSON에서 멘션 노드 id 수집 → `mentionedUserIds`로 소켓 emit**, **(b) 서버가 검증·저장·USER_MENTION 팬아웃**. 토큰을 본문에 심지 않으므로(아래 §1의 토큰 파싱 불필요) 마크다운 충돌도 없다. **소켓 경로 전용**(기존 그룹 멘션과 동일, REST 첨부 메시지의 멘션은 기존처럼 미팬아웃 — 별도 후속).

### 1. 토큰 형식 (불필요 — id는 `mentionedUserIds`로 전달)
- 저장 토큰: **`@[표시이름](userId)`** (마크다운 링크형, 사람이 읽을 수 있고 id 해석). 그룹의 `@@slug`와 공존.
- 렌더(`MarkdownContent`): 토큰을 `@표시이름` 칩으로 렌더(현재 이름은 메시지의 mentions 메타 또는 사용자 조회로 보정). 클릭 동작은 차후(이번 범위 외, 멘션 하이라이트만).

### 2. 작성기 자동완성 (`ChatInput`)
- `@`(단일, 그룹 `@@`와 구분) 입력 시 채널 가시 멤버 검색 팝업. `GET /api/v1/users/search`(+채널 가시성 필터) 재사용.
- 선택 시 커서 위치에 토큰 삽입. 키보드 내비(↑↓/Enter/Esc) 지원.
- `@all`, `@@group`은 기존대로(텍스트). 이번엔 @user 자동완성만 추가.

### 3. 서버 파싱·검증·저장·팬아웃 (`apps/api/src/socket/chat-handler.ts`)
- 본문에서 `@[..](userId)` 토큰의 userId 추출.
- **채널 가시성 검증**: 추출 userId가 해당 채널을 볼 수 있는 사용자(공개=enrollment, 비공개=ChannelMember+관리역할+ADMIN)인지 확인. 통과분만 채택. (그룹 팬아웃의 가시성 로직 재사용)
- `Message.mentions`에 `{ type: 'user', userId }` 추가(기존 `{type:'group',groupId}`와 배열 공존).
- `USER_MENTION` 알림 팬아웃: 검증된 userId(발신자 제외)에게 `Notification(type=USER_MENTION)` 생성. 그룹/@all 팬아웃과 동일 패턴의 신규 `fanout-user-mention`.

### 4. 스키마/계약
- `NotificationType` enum에 `USER_MENTION` 추가 — **비파괴 enum ADD VALUE migration**(Tier 2). `Message.mentions`는 기존 `Json?` 그대로(형태만 확장).
- `SendMessage` 이벤트/스키마: 필요 시 `mentionedUserIds`를 클라가 함께 보낼 수 있게(서버는 본문 토큰 기준으로 재검증 — 클라 입력 불신). 그룹과 동일 정책.

### 5. 테스트 (PR1)
- 토큰 파서: userId 추출(단일/복수/혼합/그룹 토큰과 공존/잘못된 토큰 무시).
- 가시성 검증: 비가시 사용자 제외, 발신자 제외.
- 자동완성 유틸(쿼리 → 후보 필터) 단위 테스트.
- 렌더: 토큰 → @이름 칩.

---

## PR2 — 사이드바 카운트 멘션 전용화 + 신호 분리

### 1. 서버 `/api/v1/unread` (및 `/classes/[classId]/unread`)
- 응답을 채널별 `{ channelId, hasUnread: boolean, mentionCount: number }`로 확장.
  - `hasUnread` = `lastReadAt` 이후 비삭제 메시지 존재 여부(불리언). read state 없으면 메시지 존재 여부.
  - `mentionCount` = 내 멘션 알림(`GROUP_MENTION | USER_MENTION`, @all 포함) 중 **연관 메시지 `createdAt > lastReadAt`** 인 수.
    - 구현: `Notification`(userId, channelId, type in (...)) ⨝ `Message.createdAt > lastReadAt` 카운트. (notification 자체 `createdAt`로 근사하지 않고 메시지 시각 기준 → read와 정합)
  - **DM 채널**: `hasUnread`=`mentionCount`= `lastReadAt` 이후 메시지 수(항상 카운트). (DM은 멘션 개념 없이 전부 카운트)
- 클라를 PR2에서 동시 교체하므로 기존 `unreadCount` 필드는 제거하고 `{ hasUnread, mentionCount }`로 대체한다(레거시 필드 미유지).

### 2. 클라 신호 분리 (`useUnreadCounts` → 두 신호)
- 두 맵: `hasUnreadByChannel: Map<id, boolean>`(또는 메시지 수), `mentionCountByChannel: Map<id, number>`.
- 초기/재접속/`campfire:channels:refetch`: 서버 `/api/v1/unread`로 **reconcile**.
- `chat:message:received` 수신 시(활성 채널 제외):
  - 항상 `hasUnread[channel]=true`.
  - `mentionCount[channel]++` 조건 = **서버가 브로드캐스트에 실은 권위 신호**:
    - 브로드캐스트 payload에 `mentionedUserIds: string[]`(그룹원∩가시 + @user 검증분, 발신자 제외)와 `mentionsEveryone: boolean`(@all) 추가.
    - 클라: `mentionsEveryone || mentionedUserIds.includes(myId)` 이면 ++.
  - **DM 채널**: 항상 `mentionCount++`(=hasUnread).
- mark-as-read(채널 열기): `hasUnread=false`, `mentionCount=0` 동시 클리어 + 기존 `lastReadAt` 저장. (단일 read 원천)

### 3. 사이드바 렌더 (`ChatSidebar` / `SortableChannelItem`)
- 흰색/볼드 + 좌측 흰 바 = `hasUnread`.
- 빨강 카운트 배지 = `mentionCount > 0` 일 때만(숫자=mentionCount). DM은 항상 배지(mentionCount=메시지 수).
- 스레드 주황 점 = 현행 유지.
- 음소거(muted) 채널 배지 색 등 기존 정책 유지.

### 4. 소켓 페이로드 변경 (`chat-handler` 브로드캐스트 + shared 이벤트 계약)
- `chat:message:received` payload에 `mentionedUserIds`, `mentionsEveryone` 추가(서버 권위 해석값). **기존 이벤트 확장**(신규 이벤트 추가 없음 — 소켓 표면 최소화).

### 5. 테스트 (PR2)
- `/api/v1/unread` 계산: hasUnread/mentionCount 분리, DM 전수 카운트, lastReadAt 경계, 멘션 없는 메시지는 mentionCount 0.
- 클라 신호 reducer: chat:message:received로 hasUnread만/멘션 시 mentionCount++/DM 항상++/활성채널 skip/markRead 클리어.
- 사이드바 렌더: hasUnread→볼드, mentionCount>0→배지, mention 0 + hasUnread→볼드만(배지 없음).

---

## 버그 안전 불변식 (사용자 우려 핵심)

1. **단일 read 원천 = `lastReadAt`.** hasUnread·mentionCount 모두 여기서 파생. notification.isRead와 이중관리 금지.
2. **카운트는 서버 권위 멘션 신호로만.** 클라 이름 문자열 매칭 절대 금지.
3. **로드/재접속 시 항상 서버 reconcile** — 누적 increment 드리프트를 주기적으로 교정(현행 유지·강화).
4. **가시성 필터 일관**: @all/그룹/@user 모두 채널 가시 사용자만(기존 fanout 로직 재사용).
5. **활성 채널/멀티디바이스/markRead 레이스**: 기존 패턴 보존, 회귀 테스트 추가.

## 비범위 (Out of scope)

- @role / @here / @channel 등 추가 멘션 종류(요청은 @user·그룹·@all).
- 멘션 클릭 시 프로필 팝업(렌더 하이라이트까지만).
- NotificationInbox UI 변경(사이드바 배지는 파생 뷰; 인박스 자체 isRead 흐름은 그대로).
- 멘션 알림의 실시간 인박스 푸시(이번엔 사이드바 카운트 신호만 브로드캐스트 payload로 처리).
