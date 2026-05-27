# 스레드 슬랙화(Slack parity) Spec

> 작성일 2026-05-23. 현재 스레드는 이름+텍스트만 보이는 빈약한 형태다. 답글 작성이 plain
> `<input>`(멘션·이모지·첨부·마크다운 불가), 10초 폴링, 아바타·프로필 팝업·리액션 없음.
> 본 스펙은 **메인 채팅과 동일한 빌딩블록을 재사용**해 스레드를 슬랙 수준의 경험으로 끌어올린다.
> **DB 스키마 변경(마이그레이션) 없음** — 답글은 `threadId`를 가진 Message이고, 리액션·첨부는
> 이미 Message에 연결돼 있다.

## 1. 문제 (현행 분석)

`ThreadPanel.tsx` + `thread/route.ts` 기준:
- **답글 작성이 plain `<input type="text">`** — 멘션 자동완성·이모지·이미지/파일 첨부·마크다운 작성 불가. 메인 컴포저(`ChatInput`)와 격차가 큼.
- **실시간 아님** — 10초 가시성 폴링 + 본인 전송 시 로컬 append. 타인 답글이 즉시 안 보임.
- **답글에 아바타·프로필 팝업 없음** — 이름(텍스트) + 상대시각만.
- **답글에 리액션 불가.**
- **답글에 첨부 표시 없음** (작성도 불가).
- **부모 메시지 스레드 표시가 빈약** — 메인 타임라인에 "N개의 답글" 텍스트뿐. 참여자·마지막 답글 시각 없음.
- 답글 수정도 plain input.

## 2. 목표 동작 (슬랙 기준)

- 답글 작성 경험이 본문 채팅과 동일: 멘션 자동완성, 이모지, 이미지/파일 첨부, 마크다운.
- 답글이 **실시간**으로 나타남(폴링 제거).
- 답글에 **아바타 + 이름(역할색) + 클릭 시 프로필 팝업**, 연속 메시지 그룹핑, 마크다운, 첨부, **리액션**.
- 부모 메시지(메인 타임라인)에 **슬랙형 스레드 요약**: 참여자 아바타(중복 제거, 최대 3) + 답글 수 + "마지막 답글 X 전", 클릭 진입.

## 3. 설계 결정 (확정)

- **재사용 우선**: 별도의 빈약한 스레드 렌더를 폐기하고 메인 채팅의 빌딩블록을 재사용.
  - 컴포저: `ChatInput`(콜백 `onSend(content, attachments)` 기반, 첨부 지원) **그대로 재사용**.
  - 답글 행: `Avatar` + `ClickableUser`(프로필 팝업) + 역할색 이름 + `MarkdownContent` + `FileAttachment` + `ReactionBar`(messageId 기반 자가관리)로 구성.
  - **대안 기각**: 메인 `MessageItem`을 통째로 variant 재사용 — 결합도가 높고(스레드 버튼·답글 수 푸터·핀 등 메인 전용 요소) 메인 타임라인 회귀위험이 커 비채택. 동일 프리미티브로 스레드 전용 행을 구성.
- **실시간 범위**: 신규 답글은 thread POST가 `channel:{id}` 룸에 브로드캐스트 → 패널 즉시 반영. 답글 수정/삭제 실시간 전파는 기존 `chat:message:edited/deleted` 소켓 이벤트가 있으면 반영, 본인 작업은 기존대로 낙관적 갱신(메시지 edit/delete 브로드캐스트 신설은 본 스펙 범위 외 — 메인 채팅 전반에 영향).
- **마이그레이션 없음**: 답글=Message(threadId), 리액션·첨부 기존 관계 활용. 스레드 요약은 기존 데이터 집계.

## 4. 설계

### D1. Thread API 확장 (`apps/web/src/app/api/v1/messages/[messageId]/thread/route.ts`)
- **GET**: 답글 DTO에 `reactions`(집계), `attachments`, `userRole`(클래스 역할 — 이름 색상용) 추가. 부모 메시지도 동일 필드 포함해 반환(패널 상단 부모 렌더용). 메인 messages 라우트의 reaction 집계·role 배치 조회 패턴 재사용.
- **POST**: 본문 메시지처럼 `attachments[]`(검증·size cap) 수용. 작성 직후 `getEmitter()`로 `channel:{channelId}` 룸에 `chat:thread:reply:created` 이벤트(payload: 풀 답글 DTO + `parentMessageId`) 발행. 기존 THREAD_REPLY 알림 로직 유지.
  - 소켓: API 라우트에서 emitter로 발행(코어 `chat-handler.ts` 핸들러 미수정). 신규 이벤트명은 추가지만 room/event 핸들러 파일은 손대지 않음 — Review Gate 주의 항목으로 기록.

### D2. ThreadPanel 재작성 (`apps/web/src/features/chat/components/ThreadPanel.tsx`)
- **컴포저**: plain input 제거 → `<ChatInput onSend={postThreadReply} classId/channelId/channelName/channelType .../>`. `postThreadReply`는 thread POST 호출(첨부 포함).
- **답글 행(신규 내부 컴포넌트 `ThreadReplyItem`)**: `Avatar`+`ClickableUser`(프로필 팝업) + 역할색 이름 + 상대시각 + `MarkdownContent` + 첨부 시 `FileAttachment` + `ReactionBar` + 호버 툴바(이모지 추가/수정/삭제/복사). 연속 동일 작성자 그룹핑(아바타 1회).
- **부모 메시지**: 동일 리치 행으로 렌더.
- **실시간**: 소켓 `chat:thread:reply:created`(parentMessageId 일치 시 append + dedup), `chat:message:edited`/`chat:message:deleted`(해당 답글 갱신/제거), `reaction-updated`(답글 리액션 갱신) 수신. **10초 폴링 제거.** 최초 1회 fetch만.
- 본인 답글 전송은 기존처럼 낙관적 append(소켓 echo는 dedup).

### D3. 부모 메시지 스레드 요약 (메인 타임라인)
- `MessageDto`에 `threadLastReplyAt?: string | null`, `threadParticipants?: { id: string; name: string; avatarUrl?: string | null }[]` 추가(둘 다 optional). `replyCount`는 기존 필드 활용.
- 메시지 목록(`messages/route.ts`)·context 라우트에서 threadId 기준 **배치 집계**(N+1 회피): 로드된 메시지 id들에 대해 답글의 참여자(distinct user, 최대 3)·최신 답글 시각을 한 번에 조회해 매핑.
- `MessageList`의 "N개의 답글" 버튼을 슬랙형 요약으로 교체: 참여자 아바타(겹친 형태, 최대 3) + "N개의 답글" + "마지막 답글 X 전". 클릭 시 기존 `onOpenThread`.

### D4. 데이터 흐름
- 작성: ChatInput → `postThreadReply` → thread POST(첨부 업로드는 ChatInput 기존 업로드 경로) → 201 + 소켓 브로드캐스트 → 타 사용자 패널 append, 부모 요약(replyCount/lastReplyAt) 갱신.
- 부모 요약 갱신: 기존 `chat:thread:replied`/`thread-reply-added` 경로로 replyCount 증가(이미 동작). lastReplyAt·참여자는 다음 메시지 로드 시 보정(실시간 정밀 갱신은 비범위, replyCount만 즉시).

## 5. 테스트
- **thread GET/POST**(vitest): GET 응답에 reactions·attachments·userRole 포함; POST가 attachments 저장 + 권한(비참가자 403); POST 소켓 브로드캐스트 페이로드(parentMessageId+DTO) 검증(emitter mock).
- **ThreadPanel**(testing-library): ChatInput 컴포저 마운트, 답글 행에 아바타·MarkdownContent·ReactionBar·첨부 렌더, `chat:thread:reply:created` 수신 시 append, 폴링 미존재.
- **부모 요약**: `MessageList`가 participants 아바타·"마지막 답글 X 전" 렌더, 클릭 시 onOpenThread.
- **DTO**: 메시지 목록 응답에 threadLastReplyAt·threadParticipants 포함(스레드 있는 메시지 not null).

## 6. 비범위 (YAGNI)
- "채널에도 보내기"(also send to channel), 스레드 전용 뷰(Threads 사이드바). (사용자 확정 제외)
- 메시지 edit/delete 소켓 브로드캐스트 신설(메인 채팅 전반 영향 — 별도 과제).
- 스레드 요약의 participants/lastReplyAt 실시간 정밀 갱신(replyCount 즉시 + 나머지는 재로드 보정).

## 7. 영향 / 주의
- **Review Gate**: 신규 소켓 이벤트 `chat:thread:reply:created`는 API 라우트 emitter로 발행하며 코어 `apps/api/src/socket/chat-handler.ts`(room/event 핸들러)는 수정하지 않는다. 그래도 소켓 이벤트 추가이므로 리뷰에서 확인.
- 마이그레이션 없음. 활동/체류(dwell/activity) 데이터와 무관.
- ChatInput 재사용은 메인 컴포저 컴포넌트를 공유 — 스레드 측 변경이 메인에 영향 가지 않도록 props로만 분기(채널 vs 스레드 onSend), 컴포넌트 내부 수정 최소화.
