# 구조화 인라인 답장 (Discord식) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "답장"을 텍스트 50자 prepend에서 구조화 참조(`Message.replyToId`)로 전환해, 원문 한 줄 인용 렌더 + 클릭 점프 + 원작성자 알림(인앱+푸시)을 제공한다.

**Architecture:** 메시지 생성은 두 경로 — 소켓 `chat-handler.ts`(주), REST `channels/[id]/messages/route.ts`(첨부/오프라인). 두 경로 모두 `replyToId` 수용·검증·저장하고, 원작성자를 **멘션 수신자 집합에 추가**해 기존 멘션 fanout(인앱) + `dispatchMentionPush`(푸시)를 그대로 탄다. 클라는 기존 답장 미리보기 strip에서 `replyToId`를 전송하고, 메시지에 한 줄 인용을 렌더해 기존 `targetMessageId` 점프 파이프라인으로 이동한다. 스레드(`threadId`)는 무변경.

**Tech Stack:** Next.js API routes, Socket.io(apps/api), Prisma, Zod(@campfire/shared), React, Vitest, Playwright.

---

## File Structure

- `prisma/schema.prisma` — `Message.replyToId` self-relation 추가 (Review Gate 마이그레이션 동반)
- `packages/shared/src/schemas/message.ts` — `SendMessageSchema.replyToId` 추가
- `packages/shared/src/reply-preview.ts` (신규) — `buildReplyPreview()` 순수 함수 (평문·길이 제한)
- `packages/shared/src/index.ts` — export 추가
- `apps/web/src/lib/message-author.ts` 또는 라우트 직렬화부 — `replyTo` DTO 직렬화 헬퍼
- `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` — REST 생성·검증·알림
- `apps/api/src/socket/chat-handler.ts` — 소켓 생성·검증·알림
- `apps/web/src/features/chat/types.ts`(또는 MessageDto 정의처) — `replyTo` 필드
- `apps/web/src/features/chat/components/ChatPanel.tsx` — 전송 시 `replyToId` 전달(텍스트 prepend 제거)
- `apps/web/src/features/chat/components/MessageList.tsx` — 인용 참조 렌더 + 클릭 점프
- 테스트: shared 단위, 라우트/핸들러 단위, Playwright E2E

> ⚠️ **선행 확인(구현 첫 단계에서):** `MessageDto` 정확한 정의 파일, `serializeMessage` 위치, 소켓 `chat-handler` 전송 클라이언트(`useMessages`/소켓 emit), `NotificationType` enum 재사용(=`USER_MENTION`) 여부를 grep으로 확정한 뒤 해당 경로를 본 계획의 자리표시에 대입한다.

---

## Task 1: Prisma 스키마 + 마이그레이션 (⚠️ Review Gate)

**Files:**
- Modify: `prisma/schema.prisma` (model Message)
- Create: `prisma/migrations/<timestamp>_message_reply_to/migration.sql`

> Review Gate: Prisma 마이그레이션은 금지 영역. **오너 승인 후** 적용. 워크트리엔 DB가 없으므로 `prisma migrate diff`로 오프라인 생성(메모리: 오프라인 Prisma 마이그레이션).

- [ ] **Step 1: schema.prisma의 model Message에 필드 추가**

기존 `parent/replies`(ThreadReplies)는 그대로 두고 아래를 추가:
```prisma
  replyToId String?  @map("reply_to_id")
  replyTo   Message?  @relation("InlineReplies", fields: [replyToId], references: [id], onDelete: SetNull)
  inlineReplies Message[] @relation("InlineReplies")
```
인덱스 추가:
```prisma
  @@index([replyToId])
```

- [ ] **Step 2: 오프라인 마이그레이션 SQL 생성**

Run:
```bash
cd /Users/simu/Documents/GitHub/campfire/.claude/worktrees/inline-reply
npx prisma migrate diff \
  --from-schema-datamodel prisma/schema.prisma.orig \
  --to-schema-datamodel prisma/schema.prisma \
  --script > /tmp/reply.sql
```
(또는 origin/main 스키마를 from으로) 산출 SQL은 대략:
```sql
ALTER TABLE "messages" ADD COLUMN "reply_to_id" TEXT;
CREATE INDEX "messages_reply_to_id_idx" ON "messages"("reply_to_id");
ALTER TABLE "messages" ADD CONSTRAINT "messages_reply_to_id_fkey"
  FOREIGN KEY ("reply_to_id") REFERENCES "messages"("id") ON DELETE SET NULL ON UPDATE CASCADE;
```
`prisma/migrations/<timestamp>_message_reply_to/migration.sql`로 저장.

- [ ] **Step 3: prisma client 재생성 + 타입 확인**

Run: `pnpm db:generate && pnpm --filter @campfire/web typecheck`
Expected: 통과 (replyTo 관계 타입 생김)

- [ ] **Step 4: 커밋**
```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(db): Message.replyToId self-relation (인라인 답장)"
```

> 적용(`prisma migrate deploy`)은 배포 단계에서 오너 승인 하에 실행.

---

## Task 2: 공유 스키마 — SendMessageSchema.replyToId

**Files:**
- Modify: `packages/shared/src/schemas/message.ts`
- Test: `packages/shared/src/schemas/message.test.ts` (없으면 생성)

- [ ] **Step 1: 실패 테스트**
```ts
import { describe, it, expect } from 'vitest';
import { SendMessageSchema } from './message';

describe('SendMessageSchema replyToId', () => {
  it('replyToId 없이도 유효', () => {
    expect(SendMessageSchema.safeParse({ channelId: 'c1', content: '안녕' }).success).toBe(true);
  });
  it('replyToId(uuid) 허용', () => {
    const r = SendMessageSchema.safeParse({ channelId: 'c1', content: '안녕', replyToId: '11111111-1111-1111-1111-111111111111' });
    expect(r.success).toBe(true);
  });
  it('replyToId가 빈문자열이면 거부', () => {
    expect(SendMessageSchema.safeParse({ channelId: 'c1', content: '안녕', replyToId: '' }).success).toBe(false);
  });
});
```

- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter @campfire/shared test message` → FAIL (replyToId unknown/통과실패)

- [ ] **Step 3: 스키마에 필드 추가** (`message.ts`의 `z.object({...})` 안에)
```ts
  replyToId: z.string().uuid().optional(),
```

- [ ] **Step 4: 통과 확인** — Run: `pnpm --filter @campfire/shared test message` → PASS

- [ ] **Step 5: 커밋**
```bash
git add packages/shared/src/schemas/message.ts packages/shared/src/schemas/message.test.ts
git commit -m "feat(shared): SendMessageSchema replyToId"
```

---

## Task 3: 공유 순수함수 — buildReplyPreview

원문 미리보기(평문, 멘션 임베드 환원, 1줄, ~120자)를 두 경로가 공유.

**Files:**
- Create: `packages/shared/src/reply-preview.ts`
- Modify: `packages/shared/src/index.ts`
- Test: `packages/shared/src/reply-preview.test.ts`

- [ ] **Step 1: 실패 테스트**
```ts
import { describe, it, expect } from 'vitest';
import { buildReplyPreview } from './reply-preview';

describe('buildReplyPreview', () => {
  it('멘션 임베드를 평문으로 환원', () => {
    expect(buildReplyPreview('[@철수](mention:u1) 안녕')).toBe('@철수 안녕');
  });
  it('줄바꿈을 공백으로, 120자 초과는 …', () => {
    expect(buildReplyPreview('a\nb')).toBe('a b');
    expect(buildReplyPreview('x'.repeat(200)).endsWith('…')).toBe(true);
    expect(buildReplyPreview('x'.repeat(200)).length).toBe(121);
  });
  it('빈 본문(첨부전용)은 빈 문자열', () => {
    expect(buildReplyPreview('')).toBe('');
  });
});
```

- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter @campfire/shared test reply-preview` → FAIL

- [ ] **Step 3: 구현** (`mentionLinksToPlainText`가 shared에 이미 있으므로 재사용)
```ts
import { mentionLinksToPlainText } from './markdown'; // 실제 export 경로는 grep으로 확인 후 대입

const MAX = 120;
export function buildReplyPreview(content: string): string {
  const plain = mentionLinksToPlainText(content).replace(/\s+/g, ' ').trim();
  return plain.length > MAX ? plain.slice(0, MAX) + '…' : plain;
}
```

- [ ] **Step 4: index.ts에 export 추가**
```ts
export { buildReplyPreview } from './reply-preview';
```

- [ ] **Step 5: 통과 확인** — Run: `pnpm --filter @campfire/shared test reply-preview` → PASS

- [ ] **Step 6: 커밋**
```bash
git add packages/shared/src/reply-preview.ts packages/shared/src/reply-preview.test.ts packages/shared/src/index.ts
git commit -m "feat(shared): buildReplyPreview 순수함수"
```

---

## Task 4: REST 메시지 라우트 — 검증·저장·직렬화·알림

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts`
- Test: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.test.ts` (기존 패턴 따름)

`replyTo` 직렬화 DTO 형태(두 경로 공유 — 헬퍼로 추출 권장):
```ts
// reply DTO
replyTo: msg.replyTo && msg.replyTo.deletedAt == null
  ? { id: msg.replyTo.id, userName: msg.replyTo.user.name, preview: buildReplyPreview(msg.replyTo.content), hasAttachment: msg.replyTo._count.attachments > 0, isDeleted: false }
  : msg.replyTo ? { id: msg.replyTo.id, userName: msg.replyTo.user.name, preview: '', hasAttachment: false, isDeleted: true }
  : null
```

- [ ] **Step 1: 실패 테스트 (검증 + 알림)**
```ts
// 핵심 케이스:
// 1) 다른 채널의 replyToId → 무시하고 저장(replyToId=null)
// 2) 같은 채널 원문 답장 → message.replyToId 저장, 응답 data.replyTo.preview 존재
// 3) 원작성자(parent.userId)가 mentionedUserIds에 합쳐져 fanoutUserMentions 호출됨 (mock 검증)
// 4) 본인 메시지에 답장 → 원작성자 추가 안 됨
// (기존 route.test.ts의 prisma/emit mock 패턴을 그대로 사용)
```
(기존 테스트의 모킹 스타일을 따라 `prisma.message.findUnique`(parent)·`prisma.message.create`·`emitMentionPush`/`fanoutUserMentions` spy로 검증.)

- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter @campfire/web test messages/route` → FAIL

- [ ] **Step 3: 구현 — (a) 부모 검증 + (b) 저장 + (c) 직렬화 + (d) 원작성자 알림**

(a) `parsed.data.replyToId`가 있으면 부모 조회·검증 (create 전):
```ts
let replyToId: string | null = null;
let replyParentAuthorId: string | null = null;
if (parsed.data.replyToId) {
  const parent = await prisma.message.findUnique({
    where: { id: parsed.data.replyToId },
    select: { id: true, channelId: true, deletedAt: true, userId: true },
  });
  if (parent && parent.channelId === channelId && parent.deletedAt == null) {
    replyToId = parent.id;
    replyParentAuthorId = parent.userId;
  }
  // 위반(타채널/삭제/없음) → replyToId=null로 일반 전송
}
```
(b) `prisma.message.create`의 `data`에 `...(replyToId ? { replyToId } : {})`, `include`에 추가:
```ts
replyTo: { select: { id: true, content: true, deletedAt: true, user: { select: { name: true } }, _count: { select: { attachments: true } } } },
```
(c) 응답 `data`와 socket broadcast payload에 위 `replyTo` DTO 추가 (`buildReplyPreview` 사용).
(d) `mentionedUserIds` 확정 직후, 원작성자를 합집합(본인 제외):
```ts
if (replyParentAuthorId && replyParentAuthorId !== session.user.id) {
  mentionedUserIds = Array.from(new Set([...mentionedUserIds, replyParentAuthorId]));
}
```
→ 이후 `fanoutUserMentions`(인앱 USER_MENTION 알림) + `emitMentionPush`의 `mentionRecipientIds`에 자동 포함되어 푸시까지 발송됨. 중복·가시성 필터·끄기(NONE) 게이팅은 기존 로직이 처리.

- [ ] **Step 4: 통과 확인** — Run: `pnpm --filter @campfire/web test messages/route` → PASS

- [ ] **Step 5: 커밋**
```bash
git add apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts apps/web/src/app/api/v1/channels/[channelId]/messages/route.test.ts
git commit -m "feat(api): REST 답장 replyToId 저장·직렬화·원작성자 알림"
```

---

## Task 5: 소켓 chat-handler — 동일 로직 (주 경로)

**Files:**
- Modify: `apps/api/src/socket/chat-handler.ts` (`chat:message:send` 핸들러, ~189–429)
- Test: `apps/api/src/socket/chat-handler.test.ts` (기존 패턴)

> Task 4와 동일한 (a)~(d)를 소켓 경로에 적용. 단 푸시는 이 프로세스(api)에서 `dispatchMentionPush` 직접 호출(이미 그렇게 되어 있음) — 원작성자를 `mentionRecipientIds`/인앱 fanout에 포함.

- [ ] **Step 1: 실패 테스트** — Task 4의 1~4 케이스를 소켓 핸들러 입력(payload에 `replyToId`)으로 재현.
- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter @campfire/api test chat-handler` → FAIL
- [ ] **Step 3: 구현** — `parsed.data.replyToId` 검증(같은 채널·미삭제) → create `data.replyToId` + `include.replyTo` → broadcast/ack payload에 `replyTo` DTO → `mentionedUserIds`에 원작성자 합집합(본인 제외). Task 4 코드 블록 그대로 적용(변수명만 핸들러 컨텍스트에 맞춤).
- [ ] **Step 4: 통과 확인** — Run: `pnpm --filter @campfire/api test chat-handler` → PASS
- [ ] **Step 5: 커밋**
```bash
git add apps/api/src/socket/chat-handler.ts apps/api/src/socket/chat-handler.test.ts
git commit -m "feat(socket): 답장 replyToId 저장·직렬화·원작성자 알림"
```

---

## Task 6: 클라이언트 타입 + 전송 (텍스트 prepend 제거)

**Files:**
- Modify: MessageDto 정의 파일(첫 단계 grep으로 확정) — `replyTo?: {...} | null` 추가
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx` (전송부 ~840–865)
- Test: 전송 페이로드 단위 테스트(있으면) 또는 Playwright(Task 8)로 커버

- [ ] **Step 1: MessageDto에 replyTo 타입 추가**
```ts
replyTo?: { id: string; userName: string; preview: string; hasAttachment: boolean; isDeleted: boolean } | null;
```

- [ ] **Step 2: 전송 페이로드 교체** — `ChatPanel.tsx`에서 텍스트 prepend(`> ${userName}: ...substring(0,50)`)를 **제거**하고, 전송 함수에 `replyToId: replyTo?.id` 전달. 소켓 emit(`chat:message:send`) payload와 REST 호출 바디 모두에 `replyToId` 포함. 전송 후 `setReplyTo(null)` 유지.
```ts
// 변경 전: content = replyTo ? `> ${replyTo.userName}: ${...substring(0,50)}\n\n${content}` : content
// 변경 후: content 그대로, payload에 replyToId 추가
send({ channelId, content, replyToId: replyTo?.id ?? undefined });
```

- [ ] **Step 3: 타입체크** — Run: `pnpm --filter @campfire/web typecheck` → PASS

- [ ] **Step 4: 커밋**
```bash
git add apps/web/src/features/chat
git commit -m "feat(web): 답장 전송을 replyToId 구조화 참조로 교체"
```

---

## Task 7: 클라이언트 렌더 — 한 줄 인용 참조 + 클릭 점프

**Files:**
- Modify: `apps/web/src/features/chat/components/MessageList.tsx` (메시지 본문 위)
- Test: Playwright(Task 8)

- [ ] **Step 1: 인용 참조 렌더** — 메시지 본문 바로 위에, `msg.replyTo`가 있으면:
```tsx
{msg.replyTo && (
  msg.replyTo.isDeleted ? (
    <div className="mb-0.5 flex items-center gap-1 text-xs text-faint-foreground">
      <CornerUpLeft size={12} /> 삭제된 메시지
    </div>
  ) : (
    <button
      type="button"
      onClick={() => onJumpToMessage?.(msg.replyTo!.id)}
      className="mb-0.5 flex w-full items-center gap-1 truncate text-left text-xs text-subtle-foreground hover:text-foreground-strong"
    >
      <CornerUpLeft size={12} className="shrink-0" />
      <span className="font-medium text-orange-600 dark:text-orange-400">{msg.replyTo.userName}</span>
      {msg.replyTo.hasAttachment && <span className="shrink-0">📎</span>}
      <span className="truncate">{msg.replyTo.preview}</span>
    </button>
  )
)}
```
(`CornerUpLeft`는 lucide-react.)

- [ ] **Step 2: onJumpToMessage 배선** — 클릭 → 기존 점프 파이프라인. `MessageList`가 받는 `targetMessageId`/`scrollNonce`를 올려주는 상위(ChatPanel/useMessages)의 setter에 연결. 화면 밖이면 `useMessages.loadContext`가 주변을 로드(이미 구현). 도착 시 하이라이트(기존 `_lib.ts`의 highlight 지속시간 사용).
```ts
// ChatPanel: const onJumpToMessage = (id: string) => { setTargetMessageId(id); bumpScrollNonce(); };
```

- [ ] **Step 3: 타입체크 + 린트** — Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint` → PASS(에러 0)

- [ ] **Step 4: 커밋**
```bash
git add apps/web/src/features/chat
git commit -m "feat(web): 답장 한 줄 인용 참조 렌더 + 클릭 점프"
```

---

## Task 8: Playwright E2E

**Files:**
- Create: `apps/web/e2e/inline-reply.spec.ts` (기존 e2e 패턴/로그인 픽스처 따름)

- [ ] **Step 1: 시나리오 테스트 작성**
```
1) 사용자A 메시지 작성
2) 사용자B가 답장 버튼 → 입력창 위 미리보기 strip 확인 → 답장 전송
3) B의 메시지에 한 줄 인용 참조(작성자 A + 미리보기) 렌더, 한 줄(말줄임) 확인
4) 인용 참조 클릭 → A의 원문으로 스크롤 + 하이라이트 확인
5) (가능 시) A 세션에서 인앱 알림(THREAD/멘션 인박스 또는 뱃지) 수신 확인
```
(테스트 계정: 운영 QA 메모리의 로컬/시드 계정 사용. 로컬 스택 시드 필요.)

- [ ] **Step 2: 실행** — Run: `pnpm --filter @campfire/web test:e2e inline-reply` → PASS

- [ ] **Step 3: 커밋**
```bash
git add apps/web/e2e/inline-reply.spec.ts
git commit -m "test(web): 인라인 답장 E2E (렌더·점프·알림)"
```

---

## 최종 검증 (DoD)

- [ ] `pnpm verify` exit 0 (lint + typecheck + test)
- [ ] 마이그레이션은 오너 승인 후 배포 단계에서 `migrate deploy`
- [ ] 비밀정보 패턴 없음, 금지영역(스키마 외) 미수정
- [ ] 런타임 QA: 답장→한 줄 인용→클릭 점프, 원작성자 인앱 알림 + (실기기) 네이티브 푸시 1건

## 미해결/주의

- `NotificationType`에 별도 `REPLY` 미추가(=`USER_MENTION` 재사용). 인박스에서 답장/멘션 구분이 필요해지면 후속 enum 확장(추가 마이그레이션).
- 강의(LECTURE) 채널은 기존 코드가 멘션 fanout/푸시를 skip함 → 답장 알림도 동일하게 skip됨. "전 범위 적용" 결정과 충돌하면 LECTURE 분기에서 답장-원작성자만 예외 허용할지 별도 결정 필요(현 계획은 기존 LECTURE skip 동작 유지).
