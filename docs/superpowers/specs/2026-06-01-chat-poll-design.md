# 채팅 투표(Poll) 기능 설계

- 날짜: 2026-06-01
- 상태: 승인됨 (브레인스토밍 완료)
- 범위: 채팅 채널의 간단한 투표 — 생성 / 투표 / 실시간 집계 / 종료

## 배경

채팅 채널(Discord형)에 간단한 투표 기능을 추가한다. 기존 **메시지 반응(Reaction)** 스택(토글·옵션별 카운트·누가 했는지·낙관적 UI·실시간 fanout)이 거의 동일한 선례라 그 패턴을 재사용한다.

## 결정 사항 (브레인스토밍)

1. **단일 선택**: 1인 1표. 재투표(다른 옵션으로 변경) 허용.
2. **실시간 결과 + 투표자 표시**: 옵션별 득표수·퍼센트 즉시 공개, 누가 어디에 투표했는지도 표시(반응처럼).
3. **작성자 수동 종료**: 작성자(또는 매니저)가 "투표 종료"로 마감. 종료 후 투표 불가, 최종 결과 고정.
4. **생성 권한**: 해당 채널에 글 쓸 수 있는 멤버 누구나.
5. **생성 UX**: 작성창의 파일/이모지 버튼 옆 "투표" 버튼 → 모달에서 질문+옵션 입력 후 생성.

## 데이터 모델 (신규)

> ⚠️ Prisma 마이그레이션 = **Review Gate**. 오너 승인 후 적용.

```prisma
model Poll {
  id          String       @id @default(uuid())
  messageId   String       @unique @map("message_id")
  question    String       @db.VarChar(300)
  createdById String       @map("created_by_id")
  closedAt    DateTime?    @map("closed_at")   // null = 진행 중
  createdAt   DateTime     @default(now()) @map("created_at")

  message   Message      @relation(fields: [messageId], references: [id], onDelete: Cascade)
  createdBy User         @relation(fields: [createdById], references: [id])
  options   PollOption[]
  votes     PollVote[]

  @@map("polls")
}

model PollOption {
  id       String @id @default(uuid())
  pollId   String @map("poll_id")
  text     String @db.VarChar(150)
  position Int

  poll  Poll       @relation(fields: [pollId], references: [id], onDelete: Cascade)
  votes PollVote[]

  @@index([pollId])
  @@map("poll_options")
}

model PollVote {
  id        String   @id @default(uuid())
  pollId    String   @map("poll_id")
  optionId  String   @map("option_id")
  userId    String   @map("user_id")
  createdAt DateTime @default(now()) @map("created_at")

  poll   Poll       @relation(fields: [pollId], references: [id], onDelete: Cascade)
  option PollOption @relation(fields: [optionId], references: [id], onDelete: Cascade)
  user   User       @relation(fields: [userId], references: [id])

  @@unique([pollId, userId]) // 1인 1표 — 재투표는 optionId update
  @@index([pollId])
  @@map("poll_votes")
}
```

`Message`에 `poll Poll?` 역참조 추가. 폴은 메시지에 1:1로 붙고(Attachment 패턴), 메시지 삭제 시 cascade.

## 공유 타입 (`packages/shared/src/contracts`)

```ts
export interface PollOptionDto {
  id: string;
  text: string;
  voteCount: number;
  voters: { id: string; name: string }[]; // 실시간 투표자 표시
  voted: boolean;                          // 현재 사용자가 이 옵션에 투표했는지
}
export interface PollDto {
  id: string;
  question: string;
  closedAt: string | null;
  createdById: string;
  totalVotes: number;
  options: PollOptionDto[];
}
// MessageDto에 추가
poll?: PollDto;
```

## 백엔드

> 새 실시간 브로드캐스트 이벤트 추가 = **Review Gate(Socket.io room/event)**. apps/api 소켓 핸들러 직접 수정은 피하고, **apps/web REST 라우트에서 redis socket-emitter(`getEmitter()`)로 채널 룸에 발행**한다(크로스 프로세스 패턴, [[reference_cross_process_socket_emit]]).

라우트(apps/web):
- `POST /api/v1/channels/[channelId]/polls` — body `{ question, options: string[] }`. 권한: 채널 쓰기(`canAccessChannelContent`). 트랜잭션으로 Message(content=question) + Poll + PollOption[] 생성 → 채널 룸에 `chat:message:received`(poll 포함 payload) 발행. 옵션 2개 미만/빈 질문 → 400.
- `POST /api/v1/polls/[pollId]/vote` — body `{ optionId }`. 권한: 채널 멤버. 종료된 폴(closedAt≠null) → 409. PollVote upsert(`@@unique[pollId,userId]` → 기존 표 있으면 optionId update). 발행: `chat:poll:updated { pollId, channelId, poll: PollDto }`(또는 최소 식별자+클라 refetch — 아래 "데이터 흐름" 참조).
- `POST /api/v1/polls/[pollId]/close` — 권한: 작성자 또는 매니저/ADMIN. closedAt=now. 발행: `chat:poll:updated`.
- 메시지 조회(GET messages)에 poll(options + 집계 + 현재 사용자 voted) join 포함.

집계: PollOption별 votes count + voters(user name) + 현재 사용자 voted 여부를 PollDto로 직렬화하는 공용 함수 `serializePoll(poll, currentUserId)`.

## 데이터 흐름 (실시간)

투표 시: 클라 낙관적 갱신 → REST `POST /polls/[id]/vote` → 서버 upsert → 채널 룸에 `chat:poll:updated` 발행 → 모든 클라(`useMessages`의 새 리스너)가 해당 메시지의 poll 갱신. 페이로드는 **갱신된 PollDto 전체**를 실어 보내 클라가 그대로 반영(단, voted는 수신자별로 다르므로 voters 목록으로 클라가 본인 voted 재계산). 종료/생성도 동일 채널 룸 이벤트.

소켓 폴백: 소켓 미연결 시 REST 응답으로 즉시 자기 화면 갱신(반응 폴백과 동일).

## 프론트엔드

- `CreatePollModal.tsx` (components/ui 또는 features/chat): 질문 input + 옵션 input 동적 추가/삭제(2~10개), 생성 버튼 → REST. ESC·딤드 닫힘(단일 레이어 패턴).
- `PollCard.tsx` (features/chat/components): 질문, 옵션별 행(텍스트 + 막대 + 카운트/퍼센트 + 투표자 아바타/이름), 본인 투표 강조, 총 N표. 진행 중이면 옵션 클릭=투표(낙관적); 종료면 잠금+최종 표시. 작성자(·매니저)에겐 "투표 종료" 버튼. 종료 배지.
- `ChatInput.tsx`: 파일/이모지 옆 "투표" 버튼(BarChart 아이콘) → `CreatePollModal` 오픈.
- `MessageList.tsx`: 메시지 본문 아래 `{msg.poll && <PollCard poll={msg.poll} .../>}`.
- `useMessages.ts`: `chat:poll:updated` 소켓 리스너 추가 → 메시지 state의 poll 갱신(반응 패턴 미러).

## 권한 / 엣지

- 생성: 채널 접근/쓰기 권한. 비공개 채널은 `canAccessChannelContent`.
- 투표: 채널 멤버. 종료된 폴 투표 → 409. 옵션 id가 해당 폴 소속인지 검증.
- 종료: 작성자 또는 매니저/ADMIN.
- 생성 검증: 질문 비어있음/옵션 2개 미만/옵션 텍스트 빈값 → 400. 옵션 최대 10개.
- 메시지 삭제 시 폴 cascade. 삭제된 메시지의 폴 투표 시도 → 404.
- 재투표: 같은 옵션 재클릭 시 동작 정의 — 단일 선택이므로 같은 옵션 재클릭은 무시(또는 표 취소는 비지원, MVP는 "변경만").

## 테스트

- API: 폴 생성(권한·검증), 투표(신규·재투표 변경·종료 후 409·타 채널 옵션 거부), 종료(권한), 메시지 조회에 poll 포함.
- `serializePoll` 단위 테스트(집계·voted).
- 컴포넌트: `PollCard`(진행/종료 렌더, 투표 클릭, 본인표 강조), `CreatePollModal`(옵션 추가/삭제·검증·생성).

## 비범위 (Out of scope)

- 복수 선택, 익명 투표, 기한 자동 마감, 결과 숨김(마감 전), 슬래시 커맨드 생성, 폴 수정, 다른 기기 동기화 외 특이 처리.

## Review Gate 항목

1. Prisma 마이그레이션(`polls`/`poll_options`/`poll_votes`) — 오너 승인 필요.
2. 새 실시간 이벤트(`chat:poll:updated`) 브로드캐스트 — Socket.io room/event 영역. apps/web에서 redis-emitter로 발행해 apps/api 핸들러 수정은 피함.
