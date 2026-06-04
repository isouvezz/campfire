# UGC 안전 기능 (신고·차단·약관) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apple 1.2/Google UGC 정책 충족을 위해 신고·차단·약관 동의 기능을 구현한다.

**Architecture:** 슬랙형 경량 접근. 차단은 단방향(차단자 기준 숨김 + DM 거부), 신고는 클래스 매니저/ADMIN 라우팅, 약관은 신규 초대 가입 시 동의. Prisma 모델 3종 추가 후 백엔드(차단→신고→약관) → 프론트 순으로. 소켓은 클라이언트 필터 위주로 Review Gate 회피.

**Tech Stack:** Next.js(apps/web) API routes + Prisma, apps/api socket(chat-handler), vitest(hoisted mockPrisma), Zustand.

**스펙**: `docs/superpowers/specs/2026-06-04-ugc-safety-design.md`

---

## ⚠️ 사전 게이트

**Task 1(마이그레이션)은 Prisma migrations = CLAUDE.md 금지영역(Review Gate).** 적용 전 오너 승인(ESCALATION) 필요. 워크트리엔 DB 없으므로 `prisma migrate diff`로 마이그레이션 SQL을 오프라인 생성하고, 승인 후 운영 배포의 `migrate deploy`로 적용한다. 승인 전까지 Task 2+ 코드는 작성하되 로컬 `prisma generate`로 타입만 확보.

---

## Task 1: Prisma 모델 (Report, UserBlock, User 필드)

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_add_ugc_safety/migration.sql` (migrate diff로 생성)

- [ ] **Step 1: schema.prisma에 enum + 모델 추가**

`prisma/schema.prisma` 끝부분에 추가:
```prisma
enum ReportTargetType { MESSAGE USER }
enum ReportReason { SPAM HARASSMENT INAPPROPRIATE OTHER }
enum ReportStatus { PENDING RESOLVED DISMISSED }

model Report {
  id              String           @id @default(uuid())
  reporterId      String           @map("reporter_id")
  reporter        User             @relation("ReportReporter", fields: [reporterId], references: [id], onDelete: Cascade)
  targetType      ReportTargetType @map("target_type")
  targetUserId    String           @map("target_user_id")
  targetUser      User             @relation("ReportTargetUser", fields: [targetUserId], references: [id], onDelete: Cascade)
  targetMessageId String?          @map("target_message_id")
  classId         String           @map("class_id")
  reason          ReportReason
  note            String?          @db.VarChar(500)
  status          ReportStatus     @default(PENDING)
  resolvedById    String?          @map("resolved_by_id")
  resolutionNote  String?          @map("resolution_note") @db.VarChar(500)
  createdAt       DateTime         @default(now()) @map("created_at")
  resolvedAt      DateTime?        @map("resolved_at")
  @@index([classId, status])
  @@index([targetUserId])
  @@map("reports")
}

model UserBlock {
  id        String   @id @default(uuid())
  blockerId String   @map("blocker_id")
  blocker   User     @relation("BlockBlocker", fields: [blockerId], references: [id], onDelete: Cascade)
  blockedId String   @map("blocked_id")
  blocked   User     @relation("BlockBlocked", fields: [blockedId], references: [id], onDelete: Cascade)
  createdAt DateTime @default(now()) @map("created_at")
  @@unique([blockerId, blockedId])
  @@index([blockerId])
  @@map("user_blocks")
}
```

`model User { ... }` 안에 필드 + 역참조 추가:
```prisma
  termsAcceptedAt    DateTime?    @map("terms_accepted_at")
  termsVersion       String?      @map("terms_version")
  reportsMade        Report[]     @relation("ReportReporter")
  reportsAgainst     Report[]     @relation("ReportTargetUser")
  blocksMade         UserBlock[]  @relation("BlockBlocker")
  blocksAgainst      UserBlock[]  @relation("BlockBlocked")
```

- [ ] **Step 2: prisma client 생성 (타입 확보)**

Run: `pnpm exec prisma generate`
Expected: 에러 없이 완료, Report/UserBlock 타입 생성

- [ ] **Step 3: 마이그레이션 SQL 오프라인 생성**

Run (워크트리 — DB 없음): `pnpm exec prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script` 가 아니라, 기존 마이그레이션 대비 diff:
참고 메모리 `reference_offline_prisma_migration` 방식대로 `prisma migrate diff`로 `prisma/migrations/<ts>_add_ugc_safety/migration.sql` 생성. CREATE TABLE reports / user_blocks + ALTER TABLE users ADD terms_accepted_at, terms_version + enum 타입 생성 포함 확인.

- [ ] **Step 4: 커밋 (⚠️ 마이그레이션 적용은 오너 승인 후)**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(db): UGC 안전용 Report·UserBlock 모델 + User 약관 필드"
```

---

## Task 2: 차단 lib 헬퍼 (서버 공용)

**Files:**
- Create: `apps/web/src/lib/blocks.ts`
- Test: `apps/web/src/lib/blocks.test.ts`

- [ ] **Step 1: 실패 테스트 작성** (`blocks.test.ts`)

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { prismaMock } = vi.hoisted(() => ({ prismaMock: { userBlock: { findMany: vi.fn() } } }));
vi.mock('@/lib/prisma', () => ({ prisma: prismaMock }));
import { getBlockedUserIds, isBlockedBy } from './blocks';

beforeEach(() => vi.clearAllMocks());

describe('getBlockedUserIds', () => {
  it('blocker가 차단한 blockedId 목록 반환', async () => {
    prismaMock.userBlock.findMany.mockResolvedValue([{ blockedId: 'u2' }, { blockedId: 'u3' }]);
    expect(await getBlockedUserIds('u1')).toEqual(['u2', 'u3']);
    expect(prismaMock.userBlock.findMany).toHaveBeenCalledWith({ where: { blockerId: 'u1' }, select: { blockedId: true } });
  });
  it('빈 userId면 빈 배열', async () => {
    expect(await getBlockedUserIds('')).toEqual([]);
    expect(prismaMock.userBlock.findMany).not.toHaveBeenCalled();
  });
});

describe('isBlockedBy', () => {
  it('recipient가 sender를 차단했으면 true', async () => {
    prismaMock.userBlock.findMany.mockResolvedValue([{ blockedId: 'sender' }]);
    expect(await isBlockedBy('recipient', 'sender')).toBe(true);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test -- blocks.test.ts`
Expected: FAIL (모듈 없음)

- [ ] **Step 3: 구현** (`apps/web/src/lib/blocks.ts`)

```typescript
import { prisma } from '@/lib/prisma';

/** blocker가 차단한 유저 id 목록 */
export async function getBlockedUserIds(blockerId: string): Promise<string[]> {
  if (!blockerId) return [];
  const rows = await prisma.userBlock.findMany({ where: { blockerId }, select: { blockedId: true } });
  return rows.map((r) => r.blockedId);
}

/** recipient가 sender를 차단했는지 */
export async function isBlockedBy(recipientId: string, senderId: string): Promise<boolean> {
  if (!recipientId || !senderId) return false;
  const blocked = await getBlockedUserIds(recipientId);
  return blocked.includes(senderId);
}
```

- [ ] **Step 4: 테스트 통과 확인** → `pnpm --filter @campfire/web test -- blocks.test.ts` PASS
- [ ] **Step 5: 커밋** `git commit -m "feat(web): 차단 조회 헬퍼(getBlockedUserIds·isBlockedBy)"`

---

## Task 3: 차단 API (POST/DELETE/GET /api/v1/blocks)

**Files:**
- Create: `apps/web/src/app/api/v1/blocks/route.ts` (GET, POST)
- Create: `apps/web/src/app/api/v1/blocks/[userId]/route.ts` (DELETE)
- Test: `apps/web/src/app/api/v1/blocks/__tests__/route.test.ts`

- [ ] **Step 1: 실패 테스트** — POST는 본인차단 400, 정상 201 + upsert 호출; GET은 목록 반환. (mockPrisma: `userBlock: { create, findMany, deleteMany }`, `auth` mock으로 session.user.id='u1')

```typescript
// 핵심 assert
expect(res.status).toBe(201);
expect(prismaMock.userBlock.create).toHaveBeenCalledWith(expect.objectContaining({ data: { blockerId: 'u1', blockedId: 'u2' } }));
// 본인차단
expect(selfRes.status).toBe(400);
```

- [ ] **Step 2: 실패 확인**

- [ ] **Step 3: 구현** — `blocks/route.ts`:
```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { getBlockedUserIds } from '@/lib/blocks';

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  const blockedUserIds = await getBlockedUserIds(session.user.id);
  return NextResponse.json({ data: { blockedUserIds } });
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { blockedId?: string };
  if (!body.blockedId || typeof body.blockedId !== 'string') return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'blockedId 필요' } }, { status: 400 });
  if (body.blockedId === session.user.id) return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '본인 차단 불가' } }, { status: 400 });
  await prisma.userBlock.upsert({
    where: { blockerId_blockedId: { blockerId: session.user.id, blockedId: body.blockedId } },
    update: {},
    create: { blockerId: session.user.id, blockedId: body.blockedId },
  });
  return NextResponse.json({ data: { ok: true } }, { status: 201 });
}
```
> 주의: 테스트가 `create`를 기대하면 `upsert`로 맞추거나 테스트를 upsert 기대로 작성. (idempotent 위해 upsert 권장 — 테스트도 upsert로)

`blocks/[userId]/route.ts`:
```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function DELETE(_req: Request, { params }: { params: Promise<{ userId: string }> }) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  const { userId } = await params;
  await prisma.userBlock.deleteMany({ where: { blockerId: session.user.id, blockedId: userId } });
  return NextResponse.json({ data: { ok: true } });
}
```

- [ ] **Step 4: 테스트 통과** (upsert 기대로 정렬)
- [ ] **Step 5: 커밋** `git commit -m "feat(web): 차단 API(blocks GET/POST/DELETE)"`

---

## Task 4: 메시지 조회에서 차단 메시지 제외

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts:58-70`
- Test: 같은 폴더 `__tests__/route.test.ts` (있으면 추가, 없으면 생성)

- [ ] **Step 1: 실패 테스트** — 요청자가 차단한 유저(getBlockedUserIds mock=['u2'])의 메시지가 `findMany where.userId.notIn`에 포함되는지 확인.

```typescript
expect(prismaMock.message.findMany).toHaveBeenCalledWith(expect.objectContaining({
  where: expect.objectContaining({ userId: { notIn: ['u2'] } }),
}));
```

- [ ] **Step 2: 실패 확인**
- [ ] **Step 3: 구현** — GET 핸들러에서 session 확보 후:
```typescript
import { getBlockedUserIds } from '@/lib/blocks';
// ...
const blockedUserIds = await getBlockedUserIds(session.user.id);
const messages = await prisma.message.findMany({
  where: {
    channelId, deletedAt: null, threadId: null,
    ...(blockedUserIds.length ? { userId: { notIn: blockedUserIds } } : {}),
  },
  // ... 기존 orderBy/take/include 유지
});
```
> 차단 0명이면 where에 notIn 미포함(쿼리 영향 없음).

- [ ] **Step 4: 테스트 통과**
- [ ] **Step 5: 커밋** `git commit -m "feat(web): 메시지 조회 시 차단 유저 메시지 제외"`

---

## Task 5: DM 전송 차단 가드 (소켓 + REST)

**Files:**
- Modify: `apps/api/src/socket/chat-handler.ts:222-226` (DM 참가자 체크 다음)
- Modify: `apps/web/src/app/api/v1/dm/route.ts:102-115` (POST, DM 생성/전송)
- Create: `apps/api/src/lib/blocks.ts` (apps/api용 동형 헬퍼 — `import { prisma } from '../lib/prisma.js'`)
- Test: `apps/api/src/lib/blocks.test.ts`

- [ ] **Step 1: apps/api 차단 헬퍼 + 테스트** (Task 2와 동형, import 경로만 `.js`)

```typescript
// apps/api/src/lib/blocks.ts
import { prisma } from './prisma.js';
export async function isBlockedBy(recipientId: string, senderId: string): Promise<boolean> {
  if (!recipientId || !senderId) return false;
  const row = await prisma.userBlock.findUnique({ where: { blockerId_blockedId: { blockerId: recipientId, blockedId: senderId } } });
  return !!row;
}
```

- [ ] **Step 2: 소켓 DM 가드** — `chat-handler.ts` DM 참가자 체크 직후:
```typescript
if (channel.type === 'DM') {
  if (!isDmParticipant(channel.name, socket.user.id)) { ack?.({ ok: false, error: 'Not a DM participant' }); return; }
  // 차단 가드: 상대가 나를 차단했으면 전송 거부
  const others = getDmParticipants(channel.name).filter((id) => id !== socket.user.id);
  for (const other of others) {
    if (await isBlockedBy(other, socket.user.id)) { ack?.({ ok: false, error: 'BLOCKED' }); return; }
  }
}
```

- [ ] **Step 3: REST DM 라우트 가드** — `dm/route.ts` POST에서 상대 userId 확보 후 동일하게 `isBlockedBy(recipientId, session.user.id)` true면 403 `{ error: { code: 'BLOCKED' } }`.

- [ ] **Step 4: 테스트** — isBlockedBy 단위 테스트 PASS + (가능하면) DM 라우트 차단 403 테스트.
- [ ] **Step 5: 커밋** `git commit -m "feat: 차단된 사용자의 DM 전송 거부(소켓+REST)"`

---

## Task 6: 멘션/푸시 fanout에서 차단 수신자 skip

**Files:**
- Modify: `apps/api/src/socket/chat-handler.ts:349-383` (pushRecipientIds 산출 후)
- Test: `apps/api/src/socket/chat-handler` 관련 또는 신규 단위 테스트

- [ ] **Step 1: 실패 테스트** — pushRecipientIds 중 발신자를 차단한 수신자가 제외되는지. (`isBlockedBy` mock)

- [ ] **Step 2: 구현** — `pushRecipientIds` 계산 직후, 차단한 수신자 필터:
```typescript
// 발신자를 차단한 수신자는 멘션/푸시 대상에서 제외
const notBlocked = await Promise.all(
  pushRecipientIds.map(async (uid) => ((await isBlockedBy(uid, socket.user.id)) ? null : uid)),
);
const finalPushIds = notBlocked.filter((x): x is string => x !== null);
// 이후 sendPushToUsers(finalPushIds, ...) 사용
```
> notification 레코드 생성(fanout*MentionNotifications)도 차단 수신자를 빼려면 각 fanout 함수의 finalIds 단계에 동일 필터 추가(선택 — 최소 범위는 푸시만). 스펙상 멘션 인앱표시까지 막으려면 fanout 내부도 필터. **권장: 푸시(finalPushIds) + 인앱 토스트 클라이언트 필터(Task 9)로 커버, notification 레코드는 유지(안읽음 카운트엔 큰 영향 없음).**

- [ ] **Step 3: 테스트 통과**
- [ ] **Step 4: 커밋** `git commit -m "feat: 차단 시 멘션/푸시 발송에서 수신자 제외"`

---

## Task 7: init에 차단목록 + 클라이언트 store

**Files:**
- Modify: `apps/web/src/app/api/v1/init/route.ts`
- Modify: 클라이언트 부트스트랩 store (init 데이터 소비처 — `apps/web/src/features/chat/` 또는 app store)
- Test: init route 테스트에 blockedUserIds 포함 확인

- [ ] **Step 1: init 응답에 blockedUserIds 추가**
```typescript
import { getBlockedUserIds } from '@/lib/blocks';
const blockedUserIds = await getBlockedUserIds(session.user.id);
const res = NextResponse.json({ data: { classes, channels, blockedUserIds } });
```

- [ ] **Step 2: 클라이언트 store에 blockedUserIds 보관** — init 소비처에서 blockedUserIds를 zustand store(예: `useChatStore` 또는 신규 `useBlockStore`)에 저장. 차단/해제 시 갱신(낙관적 업데이트 + API 호출).

- [ ] **Step 3: 테스트/타입체크 통과**
- [ ] **Step 4: 커밋** `git commit -m "feat(web): init에 차단목록 포함 + 클라이언트 store"`

---

## Task 8: 차단 UI (멤버/메시지 메뉴 + 설정 차단목록)

**Files:**
- Modify: `apps/web/src/features/chat/components/MemberPanel.tsx:258` (액션메뉴 구분선 다음)
- Modify: `apps/web/src/features/chat/components/MessageList.tsx` (데스크톱 ~348 / 모바일 ~447)
- Modify: `apps/web/src/components/ui/ProfileSettingsModal.tsx` (차단 목록 섹션) 또는 신규 `BlockListModal`

- [ ] **Step 1: 멤버 메뉴 "차단/해제"** — MemberPanel 액션메뉴에 `<Ban/>` 버튼. 클릭 → `POST/DELETE /api/v1/blocks` + store 갱신 + toast. (본인 제외)
- [ ] **Step 2: 메시지 메뉴 "이 사용자 차단"** — MessageList 데스크톱/모바일 메뉴에 항목 추가, `onBlock?.(msg.userId)` prop. 컨테이너(ChatPanel)에서 핸들러 연결.
- [ ] **Step 3: 설정 차단목록** — `GET /api/v1/blocks`로 목록 표시 + 해제 버튼.
- [ ] **Step 4: 수동 검증** — 차단 시 상대 메시지 사라짐(새로고침/소켓), DM 거부 toast. 데스크톱+모바일.
- [ ] **Step 5: 커밋** `git commit -m "feat(web): 차단 UI(멤버·메시지 메뉴 + 설정 목록)"`

---

## Task 9: 소켓 수신 메시지 클라이언트 차단 필터

**Files:**
- Modify: `apps/web/src/features/chat/hooks/useMessages.ts` (소켓 message 수신 핸들러 + setMessages)
- Modify: 멘션 인앱 토스트(`AppShell` handleNotification, `shouldNotifyMention` 호출부)

- [ ] **Step 1: 수신 메시지 필터** — useMessages에서 새 메시지 추가 시 `blockedUserIds.includes(m.userId)`면 무시. blockedUserIds는 store에서 구독.
- [ ] **Step 2: 멘션 토스트 필터** — AppShell handleNotification에서 `payload.userId`(발신자)가 차단 목록에 있으면 토스트 skip.
- [ ] **Step 3: 수동 검증** — 차단 유저가 실시간 메시지/멘션 보내도 안 보임.
- [ ] **Step 4: 커밋** `git commit -m "feat(web): 소켓 수신/멘션토스트 차단 필터"`

---

## Task 10: 신고 API (POST/GET/PATCH /api/v1/reports)

**Files:**
- Create: `apps/web/src/app/api/v1/reports/route.ts` (POST, GET)
- Create: `apps/web/src/app/api/v1/reports/[id]/route.ts` (PATCH)
- Create: `apps/web/src/lib/report-auth.ts` (매니저/ADMIN 권한 체크 헬퍼)
- Test: `apps/web/src/app/api/v1/reports/__tests__/route.test.ts`

- [ ] **Step 1: 실패 테스트** — POST 정상 201 + report.create 호출(reporterId=세션), 본인신고 400; GET은 매니저/ADMIN만(아니면 403), classId+status로 조회; PATCH는 status 전이.

- [ ] **Step 2: 구현 POST**:
```typescript
export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { targetType?: 'MESSAGE'|'USER'; targetUserId?: string; targetMessageId?: string; classId?: string; reason?: string; note?: string };
  if (!b.targetType || !b.targetUserId || !b.classId || !b.reason) return NextResponse.json({ error: { code: 'VALIDATION_ERROR' } }, { status: 400 });
  if (b.targetUserId === session.user.id) return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '본인 신고 불가' } }, { status: 400 });
  if (!['SPAM','HARASSMENT','INAPPROPRIATE','OTHER'].includes(b.reason)) return NextResponse.json({ error: { code: 'VALIDATION_ERROR' } }, { status: 400 });
  await prisma.report.create({ data: {
    reporterId: session.user.id, targetType: b.targetType, targetUserId: b.targetUserId,
    targetMessageId: b.targetMessageId ?? null, classId: b.classId, reason: b.reason as never, note: (b.note ?? '').slice(0,500) || null,
  }});
  return NextResponse.json({ data: { ok: true } }, { status: 201 });
}
```

- [ ] **Step 3: 구현 GET** — `report-auth.ts`의 `canModerate(session, classId)`(매니저 enrollment 또는 globalRole==='ADMIN') 확인 후 `prisma.report.findMany({ where: { classId, status }, include: { reporter, targetUser }, orderBy: { createdAt: 'desc' } })`. ADMIN은 classId 없이 전체 허용.

- [ ] **Step 4: 구현 PATCH** — canModerate 확인 후 `report.update({ where:{id}, data:{ status, resolvedById: session.user.id, resolvedAt: new Date(), resolutionNote }})`.

- [ ] **Step 5: 테스트 통과 + 커밋** `git commit -m "feat(web): 신고 API(reports POST/GET/PATCH)"`

---

## Task 11: 신고 UI (사유 모달 + 메뉴 항목)

**Files:**
- Create: `apps/web/src/features/chat/components/ReportModal.tsx` (사유 선택 + 제출)
- Modify: MemberPanel(라인 258 다음) + MessageList(데스크톱/모바일 메뉴)에 "신고"

- [ ] **Step 1: ReportModal** — reason 라디오(스팸/괴롭힘/부적절/기타) + note textarea + 제출 → `POST /api/v1/reports`. props: `{ targetType, targetUserId, targetMessageId?, classId }`.
- [ ] **Step 2: 메뉴 연결** — 멤버/메시지 메뉴 "신고" 클릭 → ReportModal 오픈(대상 정보 전달). classId는 현재 채널 컨텍스트에서.
- [ ] **Step 3: 수동 검증** — 신고 제출 → 성공 toast.
- [ ] **Step 4: 커밋** `git commit -m "feat(web): 신고 UI(사유 모달 + 메뉴 항목)"`

---

## Task 12: 신고함 탭 (모더레이터 처리 화면)

**Files:**
- Modify: `apps/web/src/components/ui/ClassSettingsModal/_lib.ts:9-21` (TAB_IDS + TAB_LABELS)
- Modify: `apps/web/src/components/ui/ClassSettingsModal.tsx` (탭 렌더 + 권한 게이팅)
- Create: `apps/web/src/components/ui/ClassSettingsModal/tabs/ReportsTab.tsx`

- [ ] **Step 1: 탭 등록** — `TAB_IDS`에 `'reports'`, `TAB_LABELS`에 `reports: '신고함'`. 매니저/ADMIN일 때만 탭 노출(렌더링 분기 — 기존 권한 패턴 따름).
- [ ] **Step 2: ReportsTab** — `GET /api/v1/reports?classId=&status=PENDING` 목록. 각 항목: 신고대상(메시지면 내용·작성자/유저면 대상), 신고자, 사유, 시각 + 액션 버튼: "메시지 삭제"(기존 삭제 API), "강퇴"(기존 kick), "처리완료"(PATCH RESOLVED), "기각"(PATCH DISMISSED).
- [ ] **Step 3: 수동 검증** — 신고 생성 → 신고함 탭에 노출 → 처리 시 목록에서 사라짐.
- [ ] **Step 4: 커밋** `git commit -m "feat(web): 신고함 탭(모더레이터 신고 처리)"`

---

## Task 13: 약관 페이지 + 초대 가입 동의

**Files:**
- Create: `apps/web/src/app/terms/page.tsx` (약관 정적 페이지)
- Modify: `apps/web/src/app/join/[token]/page.tsx:78` (약관 체크박스)
- Modify: `apps/web/src/app/api/v1/invitations/[token]/accept/route.ts:24-39` (신규 가입 시 termsAcceptedAt)

- [ ] **Step 1: /terms 페이지** — 금지행위(괴롭힘·욕설·불법·스팸 등) + 무관용 정책 + 신고/차단 안내 + 운영 연락처(지원 이메일). 정적 마크업.
- [ ] **Step 2: join 체크박스** — JoinPage에 `termsAgreed` state + 체크박스(라벨에 `/terms` 링크). 미체크 시 제출 버튼 disabled. accept body에 `termsAgreed: true` 포함.
- [ ] **Step 3: accept 라우트** — 신규 가입 분기에서 `b.termsAgreed`가 true가 아니면 400. `prisma.user.create` data에 `termsAcceptedAt: new Date(), termsVersion: '1.0'` 추가.
- [ ] **Step 4: 테스트** — accept 신규가입: termsAgreed 누락 시 400, 정상 시 termsAcceptedAt set 확인(mockPrisma user.create 인자).
- [ ] **Step 5: 커밋** `git commit -m "feat(web): 약관 페이지 + 초대 가입 시 동의 기록"`

---

## Task 14: 최종 검증

- [ ] `pnpm verify` (lint+typecheck+test) exit 0 — DB 통합테스트(PrismaClientInitializationError)는 워크트리 DB 부재 환경 이슈로 제외 판단
- [ ] 마이그레이션 적용은 **오너 승인 후** 운영 배포에서 `migrate deploy`
- [ ] 실기기/TestFlight·Play 내부테스트: 신고→신고함, 차단→메시지 숨김·DM거부, 초대 가입 약관 게이트
- [ ] 심사 노트 문구 준비: "초대 전용·클래스 스코프 닫힌 교육 플랫폼, 관리자 모더레이션 + 신고/차단/약관"
