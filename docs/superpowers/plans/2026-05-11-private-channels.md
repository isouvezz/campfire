# 비밀 채널 (권한·그룹·개인 단위) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 비공개 채널에 그룹 단위 접근 제어를 도입하고, 관리 역할 자동 우회를 채널별로 토글(`allowManagerBypass`)할 수 있게 한다. 토글 OFF여도 메타(rename·delete·멤버) 통제는 운영진에게 유지하고 메시지 콘텐츠만 차단한다.

**Architecture:** `ChannelGroup` 관계 테이블 + `Channel.allowManagerBypass` 컬럼 추가. 권한 분기를 `canManageChannelMeta` / `canAccessChannelContent` 두 함수로 노출해 메타·콘텐츠 권한을 분리 적용. UI는 CreateChannelModal·ChannelMembersModal에 통합 검색(사용자+그룹) + 칩 패턴 도입. 콘텐츠 차단 시 ChatPanel에 plate 렌더링. Socket `channel:access:changed` 이벤트로 그룹 멤버 변동 시 사이드바 즉시 반영. 추가로 admin audit 페이지 신설.

**Tech Stack:** Next.js 14 App Router (web + admin), Prisma 6, PostgreSQL 16, Socket.io 4, vitest + Playwright, Tailwind, TipTap.

**Spec:** `docs/superpowers/specs/2026-05-11-private-channels-design.md`

---

## File Structure

PR 단위로 모은 파일 목록.

### PR 1 — DB + Permissions Library
- Modify: `prisma/schema.prisma` — `Channel.allowManagerBypass` 추가, `ChannelGroup` 모델 신규
- Create: `prisma/migrations/<timestamp>_add_channel_groups_and_bypass/migration.sql`
- Create: `apps/web/src/lib/permissions/channel-access.ts` — 두 함수 `canManageChannelMeta`, `canAccessChannelContent`
- Create: `apps/web/src/lib/permissions/__tests__/channel-access.test.ts`
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` — 인라인 분기 → 콘텐츠 권한 함수 호출
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/[messageId]/context/route.ts`
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/pins/route.ts`
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/read/route.ts`
- Modify: `apps/web/src/app/api/v1/classes/[classId]/unread/route.ts`
- Modify: `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts` — 메타 권한 함수
- Modify: `apps/api/src/socket/chat-handler.ts` — 채널 join 권한 검사

### PR 2 — API 확장
- Modify: `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts` — POST body 확장 (initialMemberIds, initialGroupIds, allowManagerBypass)
- Create: `apps/web/src/app/api/v1/channels/[channelId]/access/route.ts` — GET (멤버·그룹·토글 조회)
- Create: `apps/web/src/app/api/v1/channels/[channelId]/groups/route.ts` — POST (그룹 배치 추가)
- Create: `apps/web/src/app/api/v1/channels/[channelId]/groups/[groupId]/route.ts` — DELETE
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/route.ts` — PATCH에 `allowManagerBypass` 지원
- Modify: `packages/shared/src/schemas/channel.ts` (또는 해당 위치) — ChannelDto에 `canAccessContent: boolean`, `allowManagerBypass: boolean` 노출
- Create: `apps/web/src/__tests__/api/private-channels-api.test.ts` — 통합 테스트

### PR 3 — UI 생성·멤버 모달
- Modify: `apps/web/src/components/ui/CreateChannelModal.tsx` — `allowManagerBypass` 토글 + 통합 검색 + 칩
- Modify: `apps/web/src/components/ui/ChannelMembersModal.tsx` — 통합 검색 + 칩 + 토글 + 안내문
- Modify: `apps/web/src/components/layout/Sidebar.tsx` — `onCreateChannel` 시그니처 변경, 새 props 전달
- Modify: `apps/web/src/components/layout/AppShell.tsx` — `handleCreateChannel` 시그니처 변경

### PR 4 — UI 콘텐츠 차단 plate + URL 처리
- Create: `apps/web/src/features/chat/components/ChannelLockedPlate.tsx` — 잠금 plate 컴포넌트
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx` — `canAccessContent === false`일 때 plate 렌더
- Modify: `apps/web/src/components/layout/AppShell.tsx` — messages fetch 403 시 toast + redirect

### PR 5 — Socket 그룹 이벤트
- Modify: `apps/api/src/socket/chat-handler.ts` — `channel:access:changed` 발화 헬퍼 추가
- Modify: `apps/web/src/app/api/v1/classes/[classId]/groups/[groupId]/members/route.ts` — 멤버 추가/제거 시 socket 발화
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/groups/route.ts` — 그룹 추가/제거 시 socket 발화
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/members/route.ts` — 멤버 추가/제거 시 socket 발화
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/route.ts` — PATCH allowManagerBypass 변경 시 socket 발화
- Modify: `apps/web/src/components/layout/AppShell.tsx` — `channel:access:changed` 수신 후 채널 목록 invalidate

### PR 6 — Admin audit 페이지
- Create: `apps/admin/src/app/private-channels/page.tsx`
- Create: `apps/web/src/app/api/v1/admin/private-channels/route.ts` — GET
- Create: `apps/web/src/app/api/v1/admin/private-channels/[channelId]/route.ts` — DELETE (강제 삭제)

---

## PR 1: DB + Permissions Library

### Task 1.1: Prisma schema — ChannelGroup + allowManagerBypass

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_add_channel_groups_and_bypass/migration.sql` (prisma migrate가 자동 생성)

- [ ] **Step 1: 브랜치 생성**

```bash
git checkout main && git pull origin main
git checkout -b feature/private-channels-1-db-permissions
```

- [ ] **Step 2: Channel 모델에 allowManagerBypass 필드 + relation 추가**

`prisma/schema.prisma`의 `model Channel { ... }` 블록 내부, `position` 필드 아래에 추가:

```prisma
  allowManagerBypass Boolean @default(true) @map("allow_manager_bypass")
```

같은 모델 relation 영역에 추가:

```prisma
  channelGroups     ChannelGroup[]
```

- [ ] **Step 3: ChannelGroup 모델 신규**

`model ChannelMember { ... }` 블록 바로 아래에 추가:

```prisma
model ChannelGroup {
  channelId  String   @map("channel_id")
  groupId    String   @map("group_id")
  addedAt    DateTime @default(now()) @map("added_at")

  channel    Channel  @relation(fields: [channelId], references: [id], onDelete: Cascade)
  group      Group    @relation(fields: [groupId], references: [id], onDelete: Cascade)

  @@id([channelId, groupId])
  @@index([groupId])
  @@map("channel_groups")
}
```

- [ ] **Step 4: Group 모델에 channelGroups relation 추가**

`model Group { ... }` 블록 relation 영역에 추가:

```prisma
  channelGroups ChannelGroup[]
```

- [ ] **Step 5: 마이그레이션 생성**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/campfire pnpm --filter @campfire/db exec prisma migrate dev --name add_channel_groups_and_bypass
```

Expected:
- `prisma/migrations/<timestamp>_add_channel_groups_and_bypass/migration.sql` 생성
- 마이그레이션이 로컬 DB에 적용
- Prisma client 재생성 완료

- [ ] **Step 6: 마이그레이션 SQL 검토**

생성된 `migration.sql` 파일 내용 확인. 다음 SQL이 포함되어야 함:

```sql
ALTER TABLE "channels" ADD COLUMN "allow_manager_bypass" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "channel_groups" (
    "channel_id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "added_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "channel_groups_pkey" PRIMARY KEY ("channel_id","group_id")
);

CREATE INDEX "channel_groups_group_id_idx" ON "channel_groups"("group_id");

ALTER TABLE "channel_groups" ADD CONSTRAINT "channel_groups_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "channel_groups" ADD CONSTRAINT "channel_groups_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

기존 비공개 채널이 `allow_manager_bypass = true`로 backfill되어 현재 동작 그대로 유지됨을 확인.

- [ ] **Step 7: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(db): channel groups + allow_manager_bypass column"
```

---

### Task 1.2: `canAccessChannelContent` (TDD)

**Files:**
- Create: `apps/web/src/lib/permissions/channel-access.ts`
- Create: `apps/web/src/lib/permissions/__tests__/channel-access.test.ts`

- [ ] **Step 1: 실패 테스트 작성 — 콘텐츠 권한 매트릭스**

`apps/web/src/lib/permissions/__tests__/channel-access.test.ts` 생성:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { canAccessChannelContent, type ChannelAccessContext } from '../channel-access';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    channel: { findUnique: vi.fn() },
    channelMember: { findUnique: vi.fn() },
    channelGroup: { findFirst: vi.fn() },
    groupMember: { findMany: vi.fn() },
  },
}));

import { prisma } from '@/lib/prisma';

const baseCtx: ChannelAccessContext = {
  channelId: 'ch1',
  userId: 'u1',
  classId: 'cls1',
  enrollment: { role: 'STUDENT' },
  userRole: 'USER',
};

function mockChannel(opts: { isPrivate: boolean; allowManagerBypass?: boolean }) {
  (prisma.channel.findUnique as any).mockResolvedValue({
    id: 'ch1', classId: 'cls1', isPrivate: opts.isPrivate,
    allowManagerBypass: opts.allowManagerBypass ?? true,
  });
}

describe('canAccessChannelContent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (prisma.channelMember.findUnique as any).mockResolvedValue(null);
    (prisma.channelGroup.findFirst as any).mockResolvedValue(null);
    (prisma.groupMember.findMany as any).mockResolvedValue([]);
  });

  it('public 채널은 누구나 접근', async () => {
    mockChannel({ isPrivate: false });
    expect(await canAccessChannelContent(baseCtx)).toBe(true);
  });

  it('전역 ADMIN은 모든 비공개 채널 접근', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    expect(await canAccessChannelContent({ ...baseCtx, userRole: 'ADMIN' })).toBe(true);
  });

  it('bypass=true + INSTRUCTOR은 자동 접근', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: true });
    expect(await canAccessChannelContent({
      ...baseCtx, enrollment: { role: 'INSTRUCTOR' },
    })).toBe(true);
  });

  it('bypass=false + INSTRUCTOR 비멤버는 차단', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    expect(await canAccessChannelContent({
      ...baseCtx, enrollment: { role: 'INSTRUCTOR' },
    })).toBe(false);
  });

  it('bypass=false + INSTRUCTOR 멤버는 접근', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    (prisma.channelMember.findUnique as any).mockResolvedValue({ id: 'm1' });
    expect(await canAccessChannelContent({
      ...baseCtx, enrollment: { role: 'INSTRUCTOR' },
    })).toBe(true);
  });

  it('MENTOR는 자동 우회 미적용, 멤버일 때만 접근', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: true });
    expect(await canAccessChannelContent({
      ...baseCtx, enrollment: { role: 'MENTOR' },
    })).toBe(false);
    (prisma.channelMember.findUnique as any).mockResolvedValue({ id: 'm1' });
    expect(await canAccessChannelContent({
      ...baseCtx, enrollment: { role: 'MENTOR' },
    })).toBe(true);
  });

  it('STUDENT 그룹 멤버 → 접근', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: true });
    (prisma.groupMember.findMany as any).mockResolvedValue([{ groupId: 'g1' }]);
    (prisma.channelGroup.findFirst as any).mockResolvedValue({ channelId: 'ch1', groupId: 'g1' });
    expect(await canAccessChannelContent(baseCtx)).toBe(true);
  });

  it('STUDENT 비멤버 비그룹 → 차단', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: true });
    expect(await canAccessChannelContent(baseCtx)).toBe(false);
  });

  it('채널 없음 → false', async () => {
    (prisma.channel.findUnique as any).mockResolvedValue(null);
    expect(await canAccessChannelContent(baseCtx)).toBe(false);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

```bash
cd apps/web
./node_modules/.bin/vitest run src/lib/permissions/__tests__/channel-access.test.ts
```

Expected: FAIL with "Cannot find module '../channel-access'"

- [ ] **Step 3: 구현 작성**

`apps/web/src/lib/permissions/channel-access.ts` 생성:

```ts
import { prisma } from '@/lib/prisma';
import type { ClassRole } from '@prisma/client';

export interface ChannelAccessContext {
  channelId: string;
  userId: string;
  classId: string;
  enrollment?: { role: ClassRole } | null;
  userRole?: string; // 'ADMIN' 등 전역 role
}

const MANAGEMENT_ROLES: ClassRole[] = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER'];

/**
 * 메타: 채널 목록 노출 / rename / delete / 멤버·그룹 관리 / allowManagerBypass 토글.
 * 토글 OFF여도 운영 역할은 항상 메타 통제 가능.
 */
export async function canManageChannelMeta(ctx: ChannelAccessContext): Promise<boolean> {
  const channel = await prisma.channel.findUnique({
    where: { id: ctx.channelId },
    select: { id: true, classId: true, isPrivate: true },
  });
  if (!channel) return false;
  if (!channel.isPrivate) return true;
  if (ctx.userRole === 'ADMIN') return true;
  if (ctx.enrollment && MANAGEMENT_ROLES.includes(ctx.enrollment.role)) return true;
  return await hasExplicitAccess(ctx);
}

/**
 * 콘텐츠: 메시지 조회·전송·핀·읽음·unread 등. 토글 OFF면 운영 역할도 차단.
 */
export async function canAccessChannelContent(ctx: ChannelAccessContext): Promise<boolean> {
  const channel = await prisma.channel.findUnique({
    where: { id: ctx.channelId },
    select: { id: true, classId: true, isPrivate: true, allowManagerBypass: true },
  });
  if (!channel) return false;
  if (!channel.isPrivate) return true;
  if (ctx.userRole === 'ADMIN') return true;
  if (channel.allowManagerBypass && ctx.enrollment && MANAGEMENT_ROLES.includes(ctx.enrollment.role)) {
    return true;
  }
  return await hasExplicitAccess(ctx);
}

async function hasExplicitAccess(ctx: ChannelAccessContext): Promise<boolean> {
  const member = await prisma.channelMember.findUnique({
    where: { channelId_userId: { channelId: ctx.channelId, userId: ctx.userId } },
  });
  if (member) return true;

  const userGroups = await prisma.groupMember.findMany({
    where: { userId: ctx.userId },
    select: { groupId: true },
  });
  if (userGroups.length === 0) return false;

  const groupAccess = await prisma.channelGroup.findFirst({
    where: { channelId: ctx.channelId, groupId: { in: userGroups.map((g) => g.groupId) } },
  });
  return groupAccess !== null;
}
```

- [ ] **Step 4: 테스트 통과 확인**

```bash
./node_modules/.bin/vitest run src/lib/permissions/__tests__/channel-access.test.ts
```

Expected: 9 tests pass.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/permissions/
git commit -m "feat(permissions): canManageChannelMeta + canAccessChannelContent"
```

---

### Task 1.3: `canManageChannelMeta` 테스트 보강

**Files:**
- Modify: `apps/web/src/lib/permissions/__tests__/channel-access.test.ts`

- [ ] **Step 1: 메타 분기 매트릭스 테스트 추가**

`channel-access.test.ts` 파일 하단에 `describe` 블록 추가:

```ts
import { canManageChannelMeta } from '../channel-access';

describe('canManageChannelMeta', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (prisma.channelMember.findUnique as any).mockResolvedValue(null);
    (prisma.channelGroup.findFirst as any).mockResolvedValue(null);
    (prisma.groupMember.findMany as any).mockResolvedValue([]);
  });

  it('bypass=false여도 INSTRUCTOR는 메타 통제 가능', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    expect(await canManageChannelMeta({
      ...baseCtx, enrollment: { role: 'INSTRUCTOR' },
    })).toBe(true);
  });

  it('bypass=false여도 ASSISTANT는 메타 통제 가능', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    expect(await canManageChannelMeta({
      ...baseCtx, enrollment: { role: 'ASSISTANT' },
    })).toBe(true);
  });

  it('bypass=false여도 MANAGER는 메타 통제 가능', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    expect(await canManageChannelMeta({
      ...baseCtx, enrollment: { role: 'MANAGER' },
    })).toBe(true);
  });

  it('MENTOR는 비멤버면 메타 접근 불가', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    expect(await canManageChannelMeta({
      ...baseCtx, enrollment: { role: 'MENTOR' },
    })).toBe(false);
  });

  it('STUDENT 그룹 멤버면 메타 read-only 접근', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    (prisma.groupMember.findMany as any).mockResolvedValue([{ groupId: 'g1' }]);
    (prisma.channelGroup.findFirst as any).mockResolvedValue({ channelId: 'ch1', groupId: 'g1' });
    expect(await canManageChannelMeta(baseCtx)).toBe(true);
  });

  it('전역 ADMIN은 항상 메타 접근', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    expect(await canManageChannelMeta({ ...baseCtx, userRole: 'ADMIN' })).toBe(true);
  });
});
```

- [ ] **Step 2: 테스트 실행**

```bash
./node_modules/.bin/vitest run src/lib/permissions/__tests__/channel-access.test.ts
```

Expected: 15 tests pass (9 content + 6 meta).

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/lib/permissions/__tests__/
git commit -m "test(permissions): canManageChannelMeta matrix"
```

---

### Task 1.4: 메시지 routes 권한 분기 교체 (콘텐츠 권한)

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts`
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/[messageId]/context/route.ts`

- [ ] **Step 1: messages route GET 인라인 분기 → `canAccessChannelContent`**

`apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` 상단 import 추가:

```ts
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
```

GET handler의 기존 분기 (L38-45 부근) — `if (channel.isPrivate && !isManagementRole(...) && session.user.role !== 'ADMIN') { ... channelMember.findUnique ... return 403 }` 블록을 다음으로 교체:

```ts
  const allowed = await canAccessChannelContent({
    channelId, userId: session.user.id, classId: channel.classId,
    enrollment, userRole: session.user.role,
  });
  if (!allowed) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Not a member of this private channel' } },
      { status: 403 },
    );
  }
```

기존 `channelMember.findUnique` 호출과 isPrivate 분기 인라인 코드는 모두 제거.

- [ ] **Step 2: 같은 파일 POST handler 동일 교체**

L155-162 부근의 동일 패턴을 같은 `canAccessChannelContent` 호출로 교체.

- [ ] **Step 3: context route 동일 교체**

`apps/web/src/app/api/v1/channels/[channelId]/messages/[messageId]/context/route.ts`에서 비공개 채널 분기 (L40-47 부근) 같은 패턴으로 교체.

- [ ] **Step 4: typecheck 실행**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire/apps/web
./node_modules/.bin/tsc --noEmit
```

Expected: no errors.

- [ ] **Step 5: 기존 messages 테스트 실행**

```bash
./node_modules/.bin/vitest run src/__tests__/api/messages 2>&1 | tail -30
```

Expected: 기존 테스트 모두 PASS (회귀 없음).

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/app/api/v1/channels/[channelId]/messages/
git commit -m "refactor(api): messages routes use canAccessChannelContent"
```

---

### Task 1.5: pins/read/unread routes 권한 분기 교체

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/pins/route.ts`
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/read/route.ts`
- Modify: `apps/web/src/app/api/v1/classes/[classId]/unread/route.ts`

- [ ] **Step 1: pins route 교체**

`pins/route.ts`에 import 추가 후 비공개 분기 (L30-43 부근)를 `canAccessChannelContent` 호출로 교체. messages route와 동일 패턴:

```ts
import { canAccessChannelContent } from '@/lib/permissions/channel-access';

// ... 기존 enrollment 조회 후 ...
const allowed = await canAccessChannelContent({
  channelId, userId: session.user.id, classId: channel.classId,
  enrollment, userRole: session.user.role,
});
if (!allowed) {
  return NextResponse.json(
    { error: { code: 'FORBIDDEN', message: 'Not a member' } },
    { status: 403 },
  );
}
```

기존 `channelMember.findFirst`/`isManagementRole` 인라인 분기 제거.

- [ ] **Step 2: read route 동일 교체**

`read/route.ts`의 비공개 채널 분기 (L40-50 부근)도 같은 패턴.

- [ ] **Step 3: unread route 교체**

`apps/web/src/app/api/v1/classes/[classId]/unread/route.ts`는 채널 목록을 prisma where 절로 필터링하는 패턴이라 다름. 다음으로 변경:

기존 (L28-41):
```ts
const channels = await prisma.channel.findMany({
  where: {
    classId,
    type: { not: 'DM' },
    OR: [
      { isPrivate: false },
      ...(isAdmin || isInstructor ? [{ isPrivate: true }]
        : [{ isPrivate: true, members: { some: { userId: session.user.id } } }]),
    ],
  },
  take: 50,
  select: { id: true },
});
```

교체:
```ts
import { canAccessChannelContent } from '@/lib/permissions/channel-access';

const candidateChannels = await prisma.channel.findMany({
  where: { classId, type: { not: 'DM' } },
  take: 100,
  select: { id: true, isPrivate: true, allowManagerBypass: true, classId: true },
});

const channels: { id: string }[] = [];
for (const ch of candidateChannels) {
  const allowed = await canAccessChannelContent({
    channelId: ch.id, userId: session.user.id, classId: ch.classId,
    enrollment, userRole: session.user.role,
  });
  if (allowed) channels.push({ id: ch.id });
}
```

(루프는 channel 수가 클래스당 < 50이라 N+1 우려 없음. 메모이즈 필요 시 후속 PR로.)

- [ ] **Step 4: typecheck**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire/apps/web
./node_modules/.bin/tsc --noEmit
```

Expected: no errors.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/api/v1/channels/[channelId]/pins/ \
        apps/web/src/app/api/v1/channels/[channelId]/read/ \
        apps/web/src/app/api/v1/classes/[classId]/unread/
git commit -m "refactor(api): pins/read/unread use canAccessChannelContent"
```

---

### Task 1.6: channels list route 권한 분기 교체 (메타) + canAccessContent 노출

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts`

- [ ] **Step 1: import 추가**

`apps/web/src/app/api/v1/classes/[classId]/channels/route.ts` 상단:

```ts
import { canManageChannelMeta, canAccessChannelContent } from '@/lib/permissions/channel-access';
```

- [ ] **Step 2: GET handler 분기 교체**

기존 OR 절(L30-35 부근)을 제거하고, 모든 클래스 채널을 일단 가져온 뒤 메타 권한으로 필터링 + 각 채널에 `canAccessContent` 계산:

```ts
const rawChannels = await prisma.channel.findMany({
  where: { classId, type: { not: 'DM' } },
  orderBy: { position: 'asc' },
  // 기존 select 절 유지하되 isPrivate, allowManagerBypass 포함
  select: {
    id: true, classId: true, name: true, description: true, type: true,
    isPrivate: true, allowManagerBypass: true, position: true, createdAt: true,
    // 기존 isFavorited/favoritePosition 등도 그대로
  },
});

const filtered: typeof rawChannels[number] & { canAccessContent: boolean }[] = [];
for (const ch of rawChannels) {
  const canMeta = await canManageChannelMeta({
    channelId: ch.id, userId: session.user.id, classId: ch.classId,
    enrollment, userRole: session.user.role,
  });
  if (!canMeta) continue;
  const canContent = await canAccessChannelContent({
    channelId: ch.id, userId: session.user.id, classId: ch.classId,
    enrollment, userRole: session.user.role,
  });
  filtered.push({ ...ch, canAccessContent: canContent });
}
```

응답 데이터에 `allowManagerBypass`와 `canAccessContent` 포함 — ChannelDto 타입 확장 (Step 3).

- [ ] **Step 3: ChannelDto에 필드 추가**

`packages/shared/src/schemas/channel.ts` (또는 `apps/web/src/types/channel.ts` — 코드베이스 컨벤션 따라). `ChannelDto` 인터페이스에 추가:

```ts
export interface ChannelDto {
  // 기존 필드 그대로
  allowManagerBypass: boolean;
  canAccessContent: boolean;
}
```

- [ ] **Step 4: typecheck**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
pnpm typecheck 2>&1 | tail -20
```

Expected: 사이드바·ChatPanel 등 ChannelDto 소비처에서 컴파일 에러는 없어야 함 (새 필드는 옵셔널 아니지만 추가 필드이므로 기존 사용처 영향 없음).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/api/v1/classes/[classId]/channels/route.ts \
        packages/shared/src/schemas/
git commit -m "refactor(api): channels list uses canManageChannelMeta + exposes canAccessContent"
```

---

### Task 1.7: Socket chat-handler 채널 join 권한 교체

**Files:**
- Modify: `apps/api/src/socket/chat-handler.ts`

- [ ] **Step 1: import 추가**

api 패키지는 prisma 직접 사용. `canAccessChannelContent`는 web 앱 internal이라 api에서 직접 import 불가. **방식 1**: 권한 로직을 공유 패키지로 추출. **방식 2**: api 패키지에 동일 로직 복제.

복제는 향후 drift 위험. 공유 패키지로 추출:

`packages/shared/src/permissions/channel-access.ts` 생성 — `apps/web/src/lib/permissions/channel-access.ts`와 동일 로직. **단 prisma는 매개변수로 주입** (apps/api와 apps/web prisma 인스턴스가 다름):

```ts
import type { Prisma, PrismaClient } from '@prisma/client';

export interface ChannelAccessContext {
  prisma: PrismaClient | Prisma.TransactionClient;
  channelId: string;
  userId: string;
  enrollment?: { role: string } | null;
  userRole?: string;
}

const MANAGEMENT_ROLES = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER'];

export async function canManageChannelMeta(ctx: ChannelAccessContext): Promise<boolean> {
  // 기존 로직 동일하되 prisma는 ctx.prisma 사용
  const channel = await ctx.prisma.channel.findUnique({
    where: { id: ctx.channelId },
    select: { id: true, classId: true, isPrivate: true },
  });
  if (!channel) return false;
  if (!channel.isPrivate) return true;
  if (ctx.userRole === 'ADMIN') return true;
  if (ctx.enrollment && MANAGEMENT_ROLES.includes(ctx.enrollment.role)) return true;
  return await hasExplicitAccess(ctx);
}

export async function canAccessChannelContent(ctx: ChannelAccessContext): Promise<boolean> {
  const channel = await ctx.prisma.channel.findUnique({
    where: { id: ctx.channelId },
    select: { id: true, classId: true, isPrivate: true, allowManagerBypass: true },
  });
  if (!channel) return false;
  if (!channel.isPrivate) return true;
  if (ctx.userRole === 'ADMIN') return true;
  if (channel.allowManagerBypass && ctx.enrollment && MANAGEMENT_ROLES.includes(ctx.enrollment.role)) {
    return true;
  }
  return await hasExplicitAccess(ctx);
}

async function hasExplicitAccess(ctx: ChannelAccessContext): Promise<boolean> {
  const member = await ctx.prisma.channelMember.findUnique({
    where: { channelId_userId: { channelId: ctx.channelId, userId: ctx.userId } },
  });
  if (member) return true;
  const userGroups = await ctx.prisma.groupMember.findMany({
    where: { userId: ctx.userId }, select: { groupId: true },
  });
  if (userGroups.length === 0) return false;
  const ga = await ctx.prisma.channelGroup.findFirst({
    where: { channelId: ctx.channelId, groupId: { in: userGroups.map((g) => g.groupId) } },
  });
  return ga !== null;
}
```

- [ ] **Step 2: shared 패키지 export 추가**

`packages/shared/src/index.ts`에 추가:

```ts
export { canManageChannelMeta, canAccessChannelContent, type ChannelAccessContext } from './permissions/channel-access';
```

- [ ] **Step 3: apps/web의 channel-access.ts 재작성 — shared 위임**

`apps/web/src/lib/permissions/channel-access.ts`를 다음으로 교체 (prisma 주입 wrapper):

```ts
import { prisma } from '@/lib/prisma';
import {
  canManageChannelMeta as canManageChannelMetaShared,
  canAccessChannelContent as canAccessChannelContentShared,
  type ChannelAccessContext as SharedContext,
} from '@campfire/shared';
import type { ClassRole } from '@prisma/client';

export interface ChannelAccessContext {
  channelId: string;
  userId: string;
  classId: string;
  enrollment?: { role: ClassRole } | null;
  userRole?: string;
}

function toShared(ctx: ChannelAccessContext): SharedContext {
  return { prisma, channelId: ctx.channelId, userId: ctx.userId,
           enrollment: ctx.enrollment ? { role: ctx.enrollment.role } : null,
           userRole: ctx.userRole };
}

export const canManageChannelMeta = (ctx: ChannelAccessContext) =>
  canManageChannelMetaShared(toShared(ctx));
export const canAccessChannelContent = (ctx: ChannelAccessContext) =>
  canAccessChannelContentShared(toShared(ctx));
```

- [ ] **Step 4: chat-handler.ts에서 사용**

`apps/api/src/socket/chat-handler.ts`의 `chat:channel:join` 핸들러에서 기존 isPrivate + isManagementRole + channelMember 분기를 교체:

```ts
import { canAccessChannelContent } from '@campfire/shared';
import { prisma } from '../db';  // 실제 prisma 위치 확인 후 수정

// ... handler 내부 ...
const enrollment = await prisma.enrollment.findUnique({
  where: { userId_classId: { userId, classId: channel.classId } },
  select: { role: true },
});
const user = await prisma.user.findUnique({
  where: { id: userId }, select: { role: true },
});
const allowed = await canAccessChannelContent({
  prisma, channelId, userId,
  enrollment, userRole: user?.role,
});
if (!allowed) {
  socket.emit('chat:channel:join:error', { code: 'FORBIDDEN' });
  return;
}
```

기존 인라인 분기 코드는 모두 제거.

- [ ] **Step 5: 테스트 — apps/web의 기존 테스트 재실행**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire/apps/web
./node_modules/.bin/vitest run src/lib/permissions/__tests__/channel-access.test.ts
```

Expected: 15 tests pass (wrapper 통해서도 동일 동작).

- [ ] **Step 6: typecheck + build**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
pnpm typecheck 2>&1 | tail -10
```

Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add packages/shared/src/permissions/ packages/shared/src/index.ts \
        apps/web/src/lib/permissions/ \
        apps/api/src/socket/chat-handler.ts
git commit -m "refactor(socket): chat-handler uses shared canAccessChannelContent"
```

---

### Task 1.8: PR 1 push + 생성

- [ ] **Step 1: 변경 사항 최종 확인**

```bash
git log --oneline origin/main..HEAD
```

Expected: ~7개 commit (schema/migration/permissions library/test/refactor 6개).

- [ ] **Step 2: 전체 검증**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
pnpm verify 2>&1 | tail -30
```

Expected: lint + typecheck + test 모두 pass.

- [ ] **Step 3: Push + PR**

```bash
git push -u origin feature/private-channels-1-db-permissions
gh pr create --title "feat(channels): db + permissions library — ChannelGroup + allowManagerBypass" \
  --body "$(cat <<'EOF'
## Summary

비밀 채널 (그룹·개인 단위 접근 제어) 6 PR 시리즈의 1번째 — DB 스키마 + 권한 분기 라이브러리 + 기존 인라인 분기 일괄 교체.

- ChannelGroup 관계 테이블 신규 (composite PK [channelId, groupId], groupId 역인덱스, Cascade)
- Channel.allowManagerBypass 컬럼 추가 (default true → 기존 비공개 채널 회귀 없음)
- packages/shared/src/permissions/channel-access.ts — canManageChannelMeta / canAccessChannelContent 두 함수
- apps/web wrapper로 prisma 주입 + 기존 인라인 분기 6개 endpoint 교체 (messages GET/POST, context, pins, read, unread, channels list)
- apps/api/src/socket/chat-handler.ts도 공유 함수 사용
- 권한 분기 단위 테스트 15건 (콘텐츠 9 + 메타 6)

## Test plan

- [x] pnpm verify (lint + typecheck + 단위 테스트)
- [ ] 운영 검증: 기존 비공개 채널 입장·메시지 전송 정상, 사이드바 표시 정상

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

- [ ] **Step 4: Merge + Deploy**

```bash
gh pr merge --squash --auto
# CI 통과 후 머지 확인
git fetch origin && git checkout main && git reset --hard origin/main
rm -rf /tmp/campfire-deploy.lock.d
bash infra/deploy.sh 152.70.246.166 2>&1 | tee /tmp/deploy-private-1.log | tail -30
```

Expected: deploy.sh "✅ 배포 완료" 출력 + health 모든 검사 통과.

---

## PR 2: API 확장

### Task 2.1: 브랜치 + POST channels body 확장

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts`

- [ ] **Step 1: 브랜치**

```bash
git checkout main && git pull origin main
git checkout -b feature/private-channels-2-api
```

- [ ] **Step 2: POST handler body validation 확장**

`apps/web/src/app/api/v1/classes/[classId]/channels/route.ts` POST handler에서 기존 zod schema에 필드 추가:

```ts
const CreateChannelSchema = z.object({
  name: z.string().min(1).max(50),
  type: z.enum(['TEXT', 'ANNOUNCEMENT', 'VOICE']),
  isPrivate: z.boolean().default(false),
  allowManagerBypass: z.boolean().default(true),
  initialMemberIds: z.array(z.string().min(1)).max(100).default([]),
  initialGroupIds: z.array(z.string().min(1)).max(20).default([]),
});
```

- [ ] **Step 3: 트랜잭션으로 channel + members + groups 일괄 생성**

POST handler 채널 생성부를 다음 트랜잭션으로 교체:

```ts
const result = await prisma.$transaction(async (tx) => {
  const channel = await tx.channel.create({
    data: {
      classId, name: parsed.name, type: parsed.type,
      isPrivate: parsed.isPrivate,
      allowManagerBypass: parsed.isPrivate ? parsed.allowManagerBypass : true,
      position: nextPosition,
    },
  });

  // 멤버: 클래스 enrollment 보유한 user만 허용
  const validMembers = parsed.initialMemberIds.length > 0
    ? await tx.enrollment.findMany({
        where: { classId, userId: { in: parsed.initialMemberIds } },
        select: { userId: true },
      })
    : [];
  const validMemberIds = new Set(validMembers.map((m) => m.userId));
  const skippedMemberIds = parsed.initialMemberIds.filter((id) => !validMemberIds.has(id));

  if (validMemberIds.size > 0) {
    await tx.channelMember.createMany({
      data: [...validMemberIds].map((userId) => ({ channelId: channel.id, userId })),
    });
  }

  // 그룹: 클래스 소속 group만 허용
  if (parsed.initialGroupIds.length > 0) {
    const validGroups = await tx.group.findMany({
      where: { classId, id: { in: parsed.initialGroupIds } },
      select: { id: true },
    });
    if (validGroups.length !== parsed.initialGroupIds.length) {
      throw new Error('INVALID_GROUP_IDS');
    }
    await tx.channelGroup.createMany({
      data: validGroups.map((g) => ({ channelId: channel.id, groupId: g.id })),
    });
  }

  return { channel, skippedMemberIds };
});
```

`INVALID_GROUP_IDS` 에러는 400으로 catch:

```ts
try {
  // ... 위 트랜잭션
} catch (err) {
  if (err instanceof Error && err.message === 'INVALID_GROUP_IDS') {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'Some groupIds do not belong to this class' } },
      { status: 400 },
    );
  }
  throw err;
}
```

- [ ] **Step 4: 응답에 skippedMemberIds 포함**

```ts
return NextResponse.json({ data: { channel: result.channel, skippedMemberIds: result.skippedMemberIds } });
```

- [ ] **Step 5: typecheck**

```bash
cd apps/web && ./node_modules/.bin/tsc --noEmit 2>&1 | tail -10
```

Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/app/api/v1/classes/[classId]/channels/route.ts
git commit -m "feat(api): POST channels accepts initialMemberIds, initialGroupIds, allowManagerBypass"
```

---

### Task 2.2: GET /channels/[id]/access endpoint

**Files:**
- Create: `apps/web/src/app/api/v1/channels/[channelId]/access/route.ts`

- [ ] **Step 1: route 작성**

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canManageChannelMeta } from '@/lib/permissions/channel-access';

export const GET = withErrorHandler(async (
  _req: Request, { params }: { params: Promise<{ channelId: string }> },
) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { channelId } = await params;

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { id: true, classId: true, isPrivate: true, allowManagerBypass: true },
  });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    select: { role: true },
  });
  const allowed = await canManageChannelMeta({
    channelId, userId: session.user.id, classId: channel.classId,
    enrollment, userRole: session.user.role,
  });
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot view access list' } }, { status: 403 });
  }

  const [members, groups] = await Promise.all([
    prisma.channelMember.findMany({
      where: { channelId },
      include: { user: { select: { id: true, name: true, avatarUrl: true } } },
    }),
    prisma.channelGroup.findMany({
      where: { channelId },
      include: {
        group: {
          select: {
            id: true, name: true, slug: true,
            _count: { select: { members: true } },
          },
        },
      },
    }),
  ]);

  return NextResponse.json({
    data: {
      members: members.map((m) => ({
        id: m.user.id, name: m.user.name, avatarUrl: m.user.avatarUrl,
      })),
      groups: groups.map((g) => ({
        id: g.group.id, name: g.group.name, slug: g.group.slug,
        memberCount: g.group._count.members,
      })),
      allowManagerBypass: channel.allowManagerBypass,
      isPrivate: channel.isPrivate,
    },
  });
});
```

- [ ] **Step 2: typecheck**

```bash
cd apps/web && ./node_modules/.bin/tsc --noEmit 2>&1 | tail -10
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/app/api/v1/channels/[channelId]/access/
git commit -m "feat(api): GET /channels/[id]/access — members + groups + bypass"
```

---

### Task 2.3: POST /channels/[id]/groups endpoint

**Files:**
- Create: `apps/web/src/app/api/v1/channels/[channelId]/groups/route.ts`

- [ ] **Step 1: route 작성**

```ts
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canManageChannelMeta } from '@/lib/permissions/channel-access';

const AddGroupsSchema = z.object({
  groupIds: z.array(z.string().min(1)).min(1).max(20),
});

export const POST = withErrorHandler(async (
  req: Request, { params }: { params: Promise<{ channelId: string }> },
) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { channelId } = await params;
  const body = await req.json();
  const parsed = AddGroupsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'Invalid body' } }, { status: 400 });
  }

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { id: true, classId: true, isPrivate: true },
  });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    select: { role: true },
  });
  const allowed = await canManageChannelMeta({
    channelId, userId: session.user.id, classId: channel.classId,
    enrollment, userRole: session.user.role,
  });
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot manage groups' } }, { status: 403 });
  }

  // 클래스 소속 검증
  const validGroups = await prisma.group.findMany({
    where: { classId: channel.classId, id: { in: parsed.data.groupIds } },
    select: { id: true },
  });
  if (validGroups.length !== parsed.data.groupIds.length) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'Some groupIds do not belong to this class' } }, { status: 400 });
  }

  await prisma.channelGroup.createMany({
    data: validGroups.map((g) => ({ channelId, groupId: g.id })),
    skipDuplicates: true,
  });

  return NextResponse.json({ data: { added: validGroups.map((g) => g.id) } });
});
```

- [ ] **Step 2: typecheck**

```bash
cd apps/web && ./node_modules/.bin/tsc --noEmit 2>&1 | tail -10
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/app/api/v1/channels/[channelId]/groups/route.ts
git commit -m "feat(api): POST /channels/[id]/groups — batch add"
```

---

### Task 2.4: DELETE /channels/[id]/groups/[groupId]

**Files:**
- Create: `apps/web/src/app/api/v1/channels/[channelId]/groups/[groupId]/route.ts`

- [ ] **Step 1: route 작성**

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canManageChannelMeta } from '@/lib/permissions/channel-access';

export const DELETE = withErrorHandler(async (
  _req: Request, { params }: { params: Promise<{ channelId: string; groupId: string }> },
) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { channelId, groupId } = await params;

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { id: true, classId: true },
  });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    select: { role: true },
  });
  const allowed = await canManageChannelMeta({
    channelId, userId: session.user.id, classId: channel.classId,
    enrollment, userRole: session.user.role,
  });
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot manage groups' } }, { status: 403 });
  }

  await prisma.channelGroup.deleteMany({ where: { channelId, groupId } });
  return NextResponse.json({ data: { removed: groupId } });
});
```

- [ ] **Step 2: typecheck + Commit**

```bash
cd apps/web && ./node_modules/.bin/tsc --noEmit
git add apps/web/src/app/api/v1/channels/[channelId]/groups/[groupId]/
git commit -m "feat(api): DELETE /channels/[id]/groups/[groupId]"
```

---

### Task 2.5: PATCH /channels/[id] — allowManagerBypass 지원

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/route.ts`

- [ ] **Step 1: zod schema 확장**

PATCH handler의 body schema에 추가:

```ts
const UpdateChannelSchema = z.object({
  name: z.string().min(1).max(50).optional(),
  description: z.string().max(200).optional(),
  allowManagerBypass: z.boolean().optional(),
});
```

- [ ] **Step 2: handler 권한 검증을 `canManageChannelMeta`로**

기존 권한 분기 (관리 역할 체크)를 `canManageChannelMeta` 호출로 교체:

```ts
import { canManageChannelMeta } from '@/lib/permissions/channel-access';

const enrollment = await prisma.enrollment.findUnique({
  where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
  select: { role: true },
});
const allowed = await canManageChannelMeta({
  channelId, userId: session.user.id, classId: channel.classId,
  enrollment, userRole: session.user.role,
});
if (!allowed) {
  return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot manage channel' } }, { status: 403 });
}
```

추가로 — 채널 관리는 **권한자(INSTRUCTOR/ASSISTANT/MANAGER/ADMIN)만** 가능해야 하므로 enrollment.role 추가 검사:

```ts
const isManagementOrAdmin = session.user.role === 'ADMIN' ||
  (enrollment && ['INSTRUCTOR','ASSISTANT','MANAGER'].includes(enrollment.role));
if (!isManagementOrAdmin) {
  return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only managers can edit channel' } }, { status: 403 });
}
```

(메타 권한은 STUDENT/MENTOR 그룹 멤버도 read-only 보지만 PATCH는 명시 관리 권한자만.)

- [ ] **Step 3: update 로직에 allowManagerBypass 포함**

```ts
const updated = await prisma.channel.update({
  where: { id: channelId },
  data: {
    ...(parsed.data.name !== undefined && { name: parsed.data.name }),
    ...(parsed.data.description !== undefined && { description: parsed.data.description }),
    ...(parsed.data.allowManagerBypass !== undefined && { allowManagerBypass: parsed.data.allowManagerBypass }),
  },
});
```

- [ ] **Step 4: typecheck + Commit**

```bash
cd apps/web && ./node_modules/.bin/tsc --noEmit
git add apps/web/src/app/api/v1/channels/[channelId]/route.ts
git commit -m "feat(api): PATCH /channels/[id] supports allowManagerBypass"
```

---

### Task 2.6: API 통합 테스트

**Files:**
- Create: `apps/web/src/__tests__/api/private-channels-api.test.ts`

- [ ] **Step 1: 테스트 작성 (실 DB 기준 — 기존 통합 테스트 패턴 참고)**

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { prisma } from '@/lib/prisma';

vi.mock('@/lib/auth', () => ({
  auth: vi.fn(),
}));
import { auth } from '@/lib/auth';

// Test fixture helpers (구체 이름은 기존 test-helpers 컨벤션 확인 후 조정)
async function createTestClass() {
  const cls = await prisma.class.create({ data: { name: 'Test Class', cohort: 5 } });
  return cls;
}

async function createTestUser(role = 'USER') {
  return prisma.user.create({
    data: { email: `t${Math.random()}@x.com`, name: 'Test', passwordHash: 'x', role },
  });
}

async function enroll(userId: string, classId: string, role: 'STUDENT'|'INSTRUCTOR'|'ASSISTANT'|'MANAGER'|'MENTOR') {
  return prisma.enrollment.create({ data: { userId, classId, role } });
}

describe('Private channels API', () => {
  let classId: string;
  let instructor: { id: string };
  let student: { id: string };
  let channelId: string;

  beforeAll(async () => {
    const cls = await createTestClass();
    classId = cls.id;
    instructor = await createTestUser('USER');
    student = await createTestUser('USER');
    await enroll(instructor.id, classId, 'INSTRUCTOR');
    await enroll(student.id, classId, 'STUDENT');
  });

  afterAll(async () => {
    // 테스트 데이터 정리
    await prisma.channelGroup.deleteMany({ where: { channel: { classId } } });
    await prisma.channelMember.deleteMany({ where: { channel: { classId } } });
    await prisma.channel.deleteMany({ where: { classId } });
    await prisma.enrollment.deleteMany({ where: { classId } });
    await prisma.class.delete({ where: { id: classId } });
    await prisma.user.deleteMany({ where: { id: { in: [instructor.id, student.id] } } });
  });

  it('POST /channels — initialMemberIds + initialGroupIds + allowManagerBypass false', async () => {
    (auth as any).mockResolvedValue({ user: { id: instructor.id, role: 'USER' } });

    const group = await prisma.group.create({
      data: { classId, name: 'Mentors', slug: 'mentors', createdById: instructor.id },
    });

    const { POST } = await import('@/app/api/v1/classes/[classId]/channels/route');
    const res = await POST(
      new Request(`http://localhost/api/v1/classes/${classId}/channels`, {
        method: 'POST',
        body: JSON.stringify({
          name: 'secret', type: 'TEXT', isPrivate: true,
          allowManagerBypass: false,
          initialMemberIds: [student.id],
          initialGroupIds: [group.id],
        }),
      }),
      { params: Promise.resolve({ classId }) } as any,
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    channelId = json.data.channel.id;
    expect(json.data.skippedMemberIds).toEqual([]);

    const ch = await prisma.channel.findUnique({ where: { id: channelId } });
    expect(ch?.allowManagerBypass).toBe(false);
    const groups = await prisma.channelGroup.findMany({ where: { channelId } });
    expect(groups.length).toBe(1);
  });

  it('GET messages — INSTRUCTOR 비멤버 + bypass=false → 403', async () => {
    (auth as any).mockResolvedValue({ user: { id: instructor.id, role: 'USER' } });
    const { GET } = await import('@/app/api/v1/channels/[channelId]/messages/route');
    const res = await GET(
      new Request(`http://localhost/api/v1/channels/${channelId}/messages`),
      { params: Promise.resolve({ channelId }) } as any,
    );
    expect(res.status).toBe(403);
  });

  it('GET channels list — INSTRUCTOR는 채널 메타는 보임', async () => {
    (auth as any).mockResolvedValue({ user: { id: instructor.id, role: 'USER' } });
    const { GET } = await import('@/app/api/v1/classes/[classId]/channels/route');
    const res = await GET(
      new Request(`http://localhost/api/v1/classes/${classId}/channels`),
      { params: Promise.resolve({ classId }) } as any,
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    const ch = json.data.find((c: any) => c.id === channelId);
    expect(ch).toBeDefined();
    expect(ch.canAccessContent).toBe(false); // bypass=false라 콘텐츠는 차단
    expect(ch.allowManagerBypass).toBe(false);
  });
});
```

- [ ] **Step 2: 테스트 실행**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/campfire_test pnpm --filter @campfire/web test src/__tests__/api/private-channels-api.test.ts 2>&1 | tail -30
```

Expected: 3 tests pass. (테스트 DB 미설정 시 실DB로 진행, 정리 절차로 부작용 없음.)

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/__tests__/api/private-channels-api.test.ts
git commit -m "test(api): private channels integration"
```

---

### Task 2.7: PR 2 push + 머지 + 배포

- [ ] **Step 1: 전체 검증**

```bash
pnpm verify 2>&1 | tail -20
```

Expected: 모든 검증 통과.

- [ ] **Step 2: Push + PR + Auto-merge + Deploy**

```bash
git push -u origin feature/private-channels-2-api
gh pr create --title "feat(api): private channels — 신규 endpoints + POST channels 확장" \
  --body "## Summary

PR 2/6 — 비밀 채널 API 확장.

- POST /classes/[id]/channels 입력 확장 (initialMemberIds, initialGroupIds, allowManagerBypass)
- GET /channels/[id]/access — 멤버·그룹·토글 조회
- POST /channels/[id]/groups — 배치 추가
- DELETE /channels/[id]/groups/[groupId]
- PATCH /channels/[id] allowManagerBypass 지원
- 통합 테스트 3건

## Test plan

- [x] vitest integration 3 pass
- [ ] 운영: 기존 채널 생성 API 정상 작동 (회귀 없음)

🤖 Generated with [Claude Code](https://claude.com/claude-code)
"
gh pr merge --squash --auto
# CI 통과 후
git fetch origin && git checkout main && git reset --hard origin/main
rm -rf /tmp/campfire-deploy.lock.d
bash infra/deploy.sh 152.70.246.166 2>&1 | tee /tmp/deploy-private-2.log | tail -20
```

Expected: deploy.sh "✅ 배포 완료".

---

## PR 3: UI 생성·멤버 모달

### Task 3.1: 브랜치 + CreateChannelModal — allowManagerBypass 토글 + state 확장

**Files:**
- Modify: `apps/web/src/components/ui/CreateChannelModal.tsx`

- [ ] **Step 1: 브랜치**

```bash
git checkout main && git pull origin main
git checkout -b feature/private-channels-3-create-members-modal
```

- [ ] **Step 2: state 확장 + 토글 UI 추가**

`CreateChannelModal.tsx`에서 기존 useState 아래에 추가:

```ts
const [allowManagerBypass, setAllowManagerBypass] = useState(true);
const [selectedMembers, setSelectedMembers] = useState<{ id: string; name: string }[]>([]);
const [selectedGroups, setSelectedGroups] = useState<{ id: string; slug: string }[]>([]);
const [searchQuery, setSearchQuery] = useState('');
const [searchResults, setSearchResults] = useState<
  { kind: 'user' | 'group'; id: string; label: string; sublabel?: string }[]
>([]);
```

isPrivate 토글 아래에 노출되는 영역 추가 (jsx):

```tsx
{isPrivate && (
  <div className="space-y-3 rounded-lg border border-zinc-700 bg-[#2c2e35]/50 p-3">
    <div className="flex items-center justify-between">
      <div>
        <div className="text-sm text-zinc-200">관리자 자동 접근 허용</div>
        <div className="mt-0.5 text-[11px] text-zinc-500">
          강사·조교·매니저가 멤버 추가 없이 이 채널을 볼 수 있습니다
        </div>
      </div>
      <button
        type="button"
        onClick={() => setAllowManagerBypass((v) => !v)}
        className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors ${
          allowManagerBypass ? 'bg-orange-500' : 'bg-zinc-600'
        }`}
      >
        <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
          allowManagerBypass ? 'translate-x-5' : 'translate-x-1'
        }`} />
      </button>
    </div>
  </div>
)}
```

- [ ] **Step 3: typecheck + visual confirm**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
pnpm --filter @campfire/web dev > /tmp/dev.log 2>&1 &
sleep 8
# 채널 생성 모달 열어 토글 보이는지 수동 확인
```

(브라우저 확인 후 dev kill)

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/components/ui/CreateChannelModal.tsx
git commit -m "feat(create-channel): allowManagerBypass toggle UI"
```

---

### Task 3.2: CreateChannelModal — 통합 검색 + 칩 UI

**Files:**
- Modify: `apps/web/src/components/ui/CreateChannelModal.tsx`

- [ ] **Step 1: 통합 검색 fetch 함수**

CreateChannelModal 내부에 추가:

```tsx
useEffect(() => {
  if (!isPrivate || searchQuery.trim() === '') {
    setSearchResults([]);
    return;
  }
  const controller = new AbortController();
  async function run() {
    try {
      const [usersRes, groupsRes] = await Promise.all([
        fetch(`/api/v1/users/search?q=${encodeURIComponent(searchQuery)}&classId=${classId}`, { signal: controller.signal }),
        fetch(`/api/v1/classes/${classId}/groups/suggestions?q=${encodeURIComponent(searchQuery)}`, { signal: controller.signal }),
      ]);
      const users = usersRes.ok ? (await usersRes.json()).data : [];
      const groups = groupsRes.ok ? (await groupsRes.json()).data : [];
      setSearchResults([
        ...groups.map((g: any) => ({
          kind: 'group' as const, id: g.id, label: g.name,
          sublabel: `@@${g.slug} · 멤버 ${g.memberCount}명`,
        })),
        ...users.map((u: any) => ({
          kind: 'user' as const, id: u.id, label: u.name,
          sublabel: u.emailPrefix,
        })),
      ]);
    } catch { /* aborted */ }
  }
  run();
  return () => controller.abort();
}, [isPrivate, searchQuery, classId]);
```

(컴포넌트 props에 `classId: string` 추가 필요 — Sidebar에서 전달받음.)

- [ ] **Step 2: 검색 input + 결과 + 칩 영역 jsx**

토글 영역 아래에 추가:

```tsx
<div className="space-y-2">
  <label className="text-xs text-zinc-400">멤버·그룹 초대</label>
  <input
    type="text"
    value={searchQuery}
    onChange={(e) => setSearchQuery(e.target.value)}
    placeholder="@사용자 또는 @@그룹 검색..."
    className="w-full rounded-md bg-zinc-800 px-3 py-2 text-sm text-white placeholder:text-zinc-500 outline-none focus:ring-1 focus:ring-orange-500"
  />
  {searchResults.length > 0 && (
    <ul className="max-h-40 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-800">
      {searchResults.map((r) => (
        <li key={`${r.kind}-${r.id}`}>
          <button
            type="button"
            onClick={() => {
              if (r.kind === 'group') {
                if (!selectedGroups.find((g) => g.id === r.id)) {
                  setSelectedGroups((prev) => [...prev, { id: r.id, slug: r.sublabel?.match(/^@@([^\s]+)/)?.[1] ?? r.label }]);
                }
              } else {
                if (!selectedMembers.find((m) => m.id === r.id)) {
                  setSelectedMembers((prev) => [...prev, { id: r.id, name: r.label }]);
                }
              }
              setSearchQuery('');
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-zinc-300 hover:bg-zinc-700"
          >
            <span className={`flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold text-white ${
              r.kind === 'group' ? 'bg-orange-700/60' : 'bg-zinc-600'
            }`}>{r.kind === 'group' ? '@@' : r.label.charAt(0)}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate">{r.label}</div>
              {r.sublabel && <div className="truncate text-[10px] text-zinc-500">{r.sublabel}</div>}
            </div>
          </button>
        </li>
      ))}
    </ul>
  )}
  {(selectedGroups.length > 0 || selectedMembers.length > 0) && (
    <div className="flex flex-wrap gap-1.5 pt-2">
      {selectedGroups.map((g) => (
        <span key={g.id} className="flex items-center gap-1 rounded bg-orange-500/20 px-2 py-0.5 text-xs text-orange-300">
          @@{g.slug}
          <button type="button" onClick={() => setSelectedGroups((prev) => prev.filter((x) => x.id !== g.id))} className="ml-0.5 text-orange-300 hover:text-white">×</button>
        </span>
      ))}
      {selectedMembers.map((m) => (
        <span key={m.id} className="flex items-center gap-1 rounded bg-blue-500/20 px-2 py-0.5 text-xs text-blue-300">
          @{m.name}
          <button type="button" onClick={() => setSelectedMembers((prev) => prev.filter((x) => x.id !== m.id))} className="ml-0.5 text-blue-300 hover:text-white">×</button>
        </span>
      ))}
    </div>
  )}
</div>
```

- [ ] **Step 3: typecheck**

```bash
cd apps/web && ./node_modules/.bin/tsc --noEmit
```

Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/components/ui/CreateChannelModal.tsx
git commit -m "feat(create-channel): unified user/group search + chips"
```

---

### Task 3.3: CreateChannelModal — onCreate 시그니처 변경

**Files:**
- Modify: `apps/web/src/components/ui/CreateChannelModal.tsx`
- Modify: `apps/web/src/components/layout/Sidebar.tsx`
- Modify: `apps/web/src/components/layout/AppShell.tsx`

- [ ] **Step 1: CreateChannelModal Props 타입 변경**

```tsx
interface CreateChannelModalProps {
  isOpen: boolean;
  classId: string;
  onClose: () => void;
  onCreate: (input: {
    name: string;
    type: 'TEXT' | 'ANNOUNCEMENT' | 'VOICE';
    isPrivate: boolean;
    allowManagerBypass: boolean;
    initialMemberIds: string[];
    initialGroupIds: string[];
  }) => void;
}
```

handleSubmit 변경:

```ts
function handleSubmit() {
  onCreate({
    name: name.trim(),
    type,
    isPrivate,
    allowManagerBypass: isPrivate ? allowManagerBypass : true,
    initialMemberIds: isPrivate ? selectedMembers.map((m) => m.id) : [],
    initialGroupIds: isPrivate ? selectedGroups.map((g) => g.id) : [],
  });
  // reset state
  setName(''); setType('TEXT'); setIsPrivate(false);
  setAllowManagerBypass(true); setSelectedMembers([]); setSelectedGroups([]);
  onClose();
}
```

- [ ] **Step 2: Sidebar의 onCreateChannel 호출 업데이트**

`Sidebar.tsx`에서 `CreateChannelModal` 사용처:

```tsx
<CreateChannelModal
  isOpen={showCreateModal}
  classId={selectedClassId ?? ''}
  onClose={() => setShowCreateModal(false)}
  onCreate={(input) => {
    onCreateChannel?.(input);
    setShowCreateModal(false);
  }}
/>
```

Sidebar의 `onCreateChannel` prop 타입도 일치하게 변경:

```ts
onCreateChannel?: (input: {
  name: string; type: 'TEXT'|'ANNOUNCEMENT'|'VOICE'; isPrivate: boolean;
  allowManagerBypass: boolean; initialMemberIds: string[]; initialGroupIds: string[];
}) => void;
```

- [ ] **Step 3: AppShell의 handleCreateChannel 변경**

`AppShell.tsx`의 채널 생성 핸들러 (POST body 구성):

```ts
const handleCreateChannel = useCallback(async (input: {
  name: string; type: 'TEXT'|'ANNOUNCEMENT'|'VOICE'; isPrivate: boolean;
  allowManagerBypass: boolean; initialMemberIds: string[]; initialGroupIds: string[];
}) => {
  if (!selectedClassId) return;
  const res = await fetch(`/api/v1/classes/${selectedClassId}/channels`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (res.ok) {
    window.dispatchEvent(new Event('campfire:channels:refetch'));
  } else {
    toast.error('채널 생성 실패');
  }
}, [selectedClassId]);
```

- [ ] **Step 4: typecheck**

```bash
cd apps/web && ./node_modules/.bin/tsc --noEmit
```

Expected: no errors.

- [ ] **Step 5: 수동 검증 (dev 서버)**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
pnpm dev > /tmp/dev.log 2>&1 &
sleep 8
```

브라우저에서:
1. 채널 만들기 → private 체크 → 토글 확인 → 사용자 1 + 그룹 1 칩 추가 → 생성
2. 생성된 채널 사이드바에 표시
3. dev 서버 종료: `pkill -f "next dev"`

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/ui/CreateChannelModal.tsx \
        apps/web/src/components/layout/Sidebar.tsx \
        apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(create-channel): wire submission with members + groups + bypass"
```

---

### Task 3.4: ChannelMembersModal — 통합 검색 + 칩 + 토글 + 안내문

**Files:**
- Modify: `apps/web/src/components/ui/ChannelMembersModal.tsx`

- [ ] **Step 1: GET /access로 초기 로드 변경**

기존 `GET /api/v1/channels/[id]/members` 호출을 `/access` endpoint로 교체:

```ts
useEffect(() => {
  if (!isOpen || !channelId) return;
  async function load() {
    const res = await fetch(`/api/v1/channels/${channelId}/access`);
    if (!res.ok) return;
    const json = await res.json();
    setMembers(json.data.members);
    setGroups(json.data.groups);
    setAllowManagerBypass(json.data.allowManagerBypass);
  }
  load();
}, [isOpen, channelId]);
```

state 추가:

```ts
const [groups, setGroups] = useState<{ id: string; name: string; slug: string; memberCount: number }[]>([]);
const [allowManagerBypass, setAllowManagerBypass] = useState(true);
const [searchQuery, setSearchQuery] = useState('');
const [searchResults, setSearchResults] = useState<...>([]);
```

- [ ] **Step 2: 통합 검색 + 칩 UI 추가**

기존 멤버 리스트 위에 추가 (CreateChannelModal과 같은 패턴):

```tsx
<div className="space-y-3">
  {/* 자동 우회 토글 */}
  <div className="flex items-start justify-between rounded-lg bg-[#2c2e35] px-3 py-2.5">
    <div className="flex-1 pr-3">
      <div className="text-sm text-zinc-200">관리자 자동 접근 허용</div>
      <div className="mt-0.5 text-[11px] text-zinc-500">
        강사·조교·매니저가 멤버 추가 없이 이 채널을 볼 수 있습니다
      </div>
      {!allowManagerBypass && (
        <div className="mt-1.5 rounded border border-orange-700/30 bg-orange-900/20 px-2 py-1 text-[11px] text-orange-300">
          이 채널의 메시지는 다른 관리자도 볼 수 없습니다. 다만 채널 자체는 다른 관리자가 삭제·통제하거나 자동 접근을 다시 켤 수 있습니다.
        </div>
      )}
    </div>
    <button
      type="button"
      onClick={() => toggleBypass(!allowManagerBypass)}
      disabled={!canEdit}
      className={`relative mt-1 inline-flex h-5 w-9 items-center rounded-full transition-colors ${
        allowManagerBypass ? 'bg-orange-500' : 'bg-zinc-600'
      } ${!canEdit ? 'opacity-50 cursor-not-allowed' : ''}`}
    >
      <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition ${
        allowManagerBypass ? 'translate-x-5' : 'translate-x-1'
      }`} />
    </button>
  </div>

  {/* 검색 input */}
  {canEdit && (
    <>
      <input
        type="text" value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
        placeholder="@사용자 또는 @@그룹 검색..."
        className="w-full rounded-md bg-zinc-800 px-3 py-2 text-sm text-white placeholder:text-zinc-500 outline-none focus:ring-1 focus:ring-orange-500"
      />
      {searchResults.length > 0 && (
        <ul className="max-h-40 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-800">
          {/* 동일 패턴, onClick 시 addMember 또는 addGroup */}
        </ul>
      )}
    </>
  )}

  {/* 현재 접근자: 그룹 칩 + 사용자 칩 */}
  <div className="flex flex-wrap gap-1.5">
    {groups.map((g) => (
      <span key={g.id} className="flex items-center gap-1 rounded bg-orange-500/20 px-2 py-0.5 text-xs text-orange-300">
        @@{g.slug}
        {canEdit && (
          <button type="button" onClick={() => removeGroup(g.id)} className="ml-0.5 text-orange-300 hover:text-white">×</button>
        )}
      </span>
    ))}
    {members.map((m) => (
      <span key={m.id} className="flex items-center gap-1 rounded bg-blue-500/20 px-2 py-0.5 text-xs text-blue-300">
        @{m.name}
        {canEdit && (
          <button type="button" onClick={() => removeMember(m.id)} className="ml-0.5 text-blue-300 hover:text-white">×</button>
        )}
      </span>
    ))}
  </div>
</div>
```

`canEdit`은 사용자의 role로 결정 (props 또는 session). 일단 props로 받아옴:

```ts
interface ChannelMembersModalProps {
  ...
  canEdit: boolean; // INSTRUCTOR/ASSISTANT/MANAGER/ADMIN에서만 true
}
```

- [ ] **Step 3: 핸들러 함수**

```ts
async function toggleBypass(next: boolean) {
  const res = await fetch(`/api/v1/channels/${channelId}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ allowManagerBypass: next }),
  });
  if (res.ok) setAllowManagerBypass(next);
}

async function addMember(userId: string, name: string) {
  const res = await fetch(`/api/v1/channels/${channelId}/members`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId }),
  });
  if (res.ok) setMembers((prev) => [...prev, { id: userId, name, avatarUrl: null }]);
}

async function removeMember(userId: string) {
  const res = await fetch(`/api/v1/channels/${channelId}/members`, {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId }),
  });
  if (res.ok) setMembers((prev) => prev.filter((m) => m.id !== userId));
}

async function addGroup(groupId: string) {
  const res = await fetch(`/api/v1/channels/${channelId}/groups`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ groupIds: [groupId] }),
  });
  if (res.ok) {
    // reload via /access endpoint
    const r = await fetch(`/api/v1/channels/${channelId}/access`);
    if (r.ok) { const j = await r.json(); setGroups(j.data.groups); }
  }
}

async function removeGroup(groupId: string) {
  const res = await fetch(`/api/v1/channels/${channelId}/groups/${groupId}`, { method: 'DELETE' });
  if (res.ok) setGroups((prev) => prev.filter((g) => g.id !== groupId));
}
```

- [ ] **Step 4: 호출처 update — canEdit prop 전달**

ChatPanel 또는 SettingsModal 등 호출처에서 session role 기반으로 `canEdit` 결정 후 props로 전달.

- [ ] **Step 5: typecheck**

```bash
cd apps/web && ./node_modules/.bin/tsc --noEmit
```

Expected: no errors.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/components/ui/ChannelMembersModal.tsx
git commit -m "feat(members-modal): unified search + chips + bypass toggle + guide"
```

---

### Task 3.5: PR 3 push + 머지 + 배포

- [ ] **Step 1: 수동 검증**

dev 서버 띄우고:
1. 채널 만들기 모달 → 사용자·그룹 칩 추가 → 생성 → 채널 settings 모달 열기 → 추가된 멤버·그룹 칩 확인
2. 토글 ON↔OFF 변경 시 안내문 노출 확인

- [ ] **Step 2: PR + merge + deploy**

```bash
pnpm verify 2>&1 | tail -10
git push -u origin feature/private-channels-3-create-members-modal
gh pr create --title "feat(ui): 비밀 채널 생성·멤버 모달 — 통합 검색 + 칩 + 토글" \
  --body "PR 3/6 — CreateChannelModal + ChannelMembersModal 재설계. Spec 5.1 + 5.2 + 5.4 + 5.5."
gh pr merge --squash --auto
git fetch origin && git checkout main && git reset --hard origin/main
rm -rf /tmp/campfire-deploy.lock.d
bash infra/deploy.sh 152.70.246.166 2>&1 | tee /tmp/deploy-private-3.log | tail -20
```

Expected: deploy.sh "✅ 배포 완료".

---

## PR 4: UI 콘텐츠 차단 plate + URL 처리

### Task 4.1: 브랜치 + ChannelLockedPlate 컴포넌트

**Files:**
- Create: `apps/web/src/features/chat/components/ChannelLockedPlate.tsx`

- [ ] **Step 1: 브랜치**

```bash
git checkout main && git pull origin main
git checkout -b feature/private-channels-4-locked-plate
```

- [ ] **Step 2: 컴포넌트 작성**

```tsx
'use client';

import { Lock } from 'lucide-react';

interface ChannelLockedPlateProps {
  canManage: boolean;
  onOpenSettings: () => void;
  onDelete: () => void;
}

export function ChannelLockedPlate({ canManage, onOpenSettings, onDelete }: ChannelLockedPlateProps) {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="max-w-md rounded-lg border border-zinc-700 bg-[#2c2e35] p-6 text-center">
        <Lock size={32} className="mx-auto text-zinc-400" />
        <h2 className="mt-3 text-base font-semibold text-white">메시지를 볼 수 없습니다</h2>
        <p className="mt-2 text-sm text-zinc-400">
          이 채널은 관리자 자동 접근이 꺼져 있어 메시지 내용에 접근할 수 없습니다.
        </p>
        {canManage && (
          <>
            <div className="mt-4 space-y-2">
              <button
                onClick={onOpenSettings}
                className="w-full rounded-md bg-orange-600 px-3 py-2 text-sm font-medium text-white hover:bg-orange-700"
              >
                채널 설정에서 자동 접근 켜기
              </button>
              <button
                onClick={onDelete}
                className="w-full rounded-md border border-zinc-700 bg-transparent px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800 hover:text-white"
              >
                채널 삭제
              </button>
            </div>
            <p className="mt-3 text-[11px] text-zinc-500">
              관리자 자동 접근을 켜면 강사·조교·매니저 전원이 이 채널 내용을 볼 수 있게 됩니다.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/features/chat/components/ChannelLockedPlate.tsx
git commit -m "feat(chat): ChannelLockedPlate component"
```

---

### Task 4.2: ChatPanel — canAccessContent === false 시 plate 렌더

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`

- [ ] **Step 1: ChannelDto에서 canAccessContent + 권한 정보 받기**

ChatPanel props에 `channel` 객체 (이미 받고 있다면 그대로) 또는 새로 `canAccessContent: boolean` 추가.

기존 ChatPanel은 channelId만 받을 가능성 — selectedChannel 전체를 받도록 변경:

```ts
interface ChatPanelProps {
  channel: ChannelDto; // 기존 channelId, channelName 대체
  classId: string;
  isPrivateChannel: boolean; // 기존 그대로
  socket: Socket | null;
  // 나머지 props
}
```

(또는 단순히 추가 prop `canAccessContent?: boolean`로 호환 유지.)

- [ ] **Step 2: render 시 plate 분기**

ChatPanel render에서 메시지 영역 직전에:

```tsx
import { ChannelLockedPlate } from './ChannelLockedPlate';

// userRole이나 session에서 canManage 결정
const canManage = userRole === 'ADMIN' ||
  ['INSTRUCTOR','ASSISTANT','MANAGER'].includes(enrollmentRole);

if (channel.isPrivate && channel.canAccessContent === false) {
  return (
    <div className="flex flex-1 flex-col">
      {/* 기존 채널 헤더는 유지 — settings 진입 가능해야 함 */}
      <ChannelHeader channel={channel} onOpenSettings={() => setSettingsOpen(true)} />
      <ChannelLockedPlate
        canManage={canManage}
        onOpenSettings={() => setSettingsOpen(true)}
        onDelete={async () => {
          if (!confirm('정말 삭제하시겠습니까?')) return;
          await fetch(`/api/v1/channels/${channel.id}`, { method: 'DELETE' });
          window.dispatchEvent(new Event('campfire:channels:refetch'));
          router.push(`/`);
        }}
      />
      {settingsOpen && <ChannelSettingsModal /* props */ />}
    </div>
  );
}

// 기존 메시지 영역 + ChatInput
```

- [ ] **Step 3: AppShell에서 selectedChannel 전체 전달**

`AppShell.tsx`에서 `<ChatPanel channelId={selectedChannel.id} ... />`을 `<ChatPanel channel={selectedChannel} ... />`로 변경. 다른 사용처도 일관성 유지.

- [ ] **Step 4: typecheck + 수동 검증**

```bash
cd apps/web && ./node_modules/.bin/tsc --noEmit
pnpm dev > /tmp/dev.log 2>&1 &
sleep 8
```

브라우저 시나리오:
1. INSTRUCTOR A로 채널 만들기 → bypass OFF → 본인만 멤버
2. INSTRUCTOR B로 로그인 → 해당 채널 사이드바 보임
3. 채널 클릭 → plate 노출 + [채널 설정에서 자동 접근 켜기], [채널 삭제] 버튼 보임
4. [자동 접근 켜기] 클릭 → settings 모달 진입 → 토글 ON → 메시지 영역 정상 노출

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx \
        apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(chat): show locked plate when canAccessContent=false"
```

---

### Task 4.3: AppShell — URL 직접 접근 403 → toast + redirect

**Files:**
- Modify: `apps/web/src/components/layout/AppShell.tsx`

- [ ] **Step 1: messages fetch wrapper에 403 handler 추가**

ChatPanel이 useEffect로 messages fetch — 또는 useMessages 훅 — 거기서 403 잡아 redirect. 가장 단순한 방법은 AppShell이 selectedChannel로 messages API ping 후 403 시 redirect:

`AppShell.tsx`의 selectedChannel 변경 useEffect에 추가:

```tsx
useEffect(() => {
  if (!selectedChannel || !selectedChannel.isPrivate) return;
  // canAccessContent 가 false면 plate가 표시되므로 fetch redirect 불필요
  if (selectedChannel.canAccessContent === false) return;
  // 권한 있는 채널인데 실제 fetch 시 403이 나는 케이스 (race) — 안전망
  let cancelled = false;
  async function probe() {
    const res = await fetch(`/api/v1/channels/${selectedChannel.id}/messages?limit=1`);
    if (cancelled) return;
    if (res.status === 403) {
      toast.error('접근 권한이 없는 채널입니다');
      router.replace('/');
    }
  }
  probe();
  return () => { cancelled = true; };
}, [selectedChannel, router, toast]);
```

- [ ] **Step 2: typecheck + 수동 검증**

```bash
cd apps/web && ./node_modules/.bin/tsc --noEmit
```

브라우저 시나리오 — STUDENT 비멤버 비그룹으로 비밀 채널 URL 직접 입력 → toast + 루트로 redirect.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(appshell): toast + redirect on 403 messages fetch"
```

---

### Task 4.4: PR 4 push + 머지 + 배포

```bash
pnpm verify 2>&1 | tail -10
git push -u origin feature/private-channels-4-locked-plate
gh pr create --title "feat(ui): 비밀 채널 콘텐츠 차단 plate + URL 접근 처리" \
  --body "PR 4/6 — ChatPanel에 canAccessContent=false 시 ChannelLockedPlate 렌더. URL 직접 접근 시 toast + redirect. Spec 6.3.1 + 6.5."
gh pr merge --squash --auto
git fetch origin && git checkout main && git reset --hard origin/main
rm -rf /tmp/campfire-deploy.lock.d
bash infra/deploy.sh 152.70.246.166 2>&1 | tee /tmp/deploy-private-4.log | tail -20
```

Expected: "✅ 배포 완료".

---

## PR 5: Socket 그룹 이벤트

### Task 5.1: 브랜치 + 발화 헬퍼

**Files:**
- Modify: `apps/api/src/socket/chat-handler.ts` (또는 별도 helper)

- [ ] **Step 1: 브랜치**

```bash
git checkout main && git pull origin main
git checkout -b feature/private-channels-5-socket
```

- [ ] **Step 2: 발화 헬퍼 추가**

`apps/api/src/socket/chat-handler.ts` (또는 신규 `apps/api/src/socket/channel-access.ts`):

```ts
import type { Server } from 'socket.io';

export function emitChannelAccessChanged(io: Server, userIds: string[]) {
  for (const userId of userIds) {
    io.to(`user:${userId}`).emit('channel:access:changed');
  }
}
```

(io 인스턴스 접근 방식은 코드베이스에 맞춤 — 기존 `class:settingsUpdated` 발화부 참고.)

- [ ] **Step 3: Commit**

```bash
git add apps/api/src/socket/
git commit -m "feat(socket): emitChannelAccessChanged helper"
```

---

### Task 5.2: 그룹 멤버 변동 endpoint에서 발화

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/groups/[groupId]/members/route.ts`

- [ ] **Step 1: POST/DELETE handler에서 발화**

기존 멤버 추가 후 다음 추가:

```ts
import { getIo } from '@/lib/socket-server';  // 기존 socket emit helper (codebase에 있을 것)

// POST handler — 멤버 추가 후
const affectedChannels = await prisma.channelGroup.findMany({
  where: { groupId }, select: { channelId: true },
});
// 추가된 user에게 영향 — channel access changed
emitChannelAccessChanged(getIo(), [addedUserId]);

// DELETE handler — 멤버 제거 후
emitChannelAccessChanged(getIo(), [removedUserId]);
```

(`getIo()`가 없다면 기존 `class:settingsUpdated` 발화부 패턴 참고.)

- [ ] **Step 2: Commit**

```bash
git add apps/web/src/app/api/v1/classes/[classId]/groups/[groupId]/members/route.ts
git commit -m "feat(socket): emit channel:access:changed on group member changes"
```

---

### Task 5.3: 채널 그룹/멤버/토글 변동 endpoint에서 발화

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/groups/route.ts`
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/groups/[groupId]/route.ts`
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/members/route.ts`
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/route.ts` (PATCH allowManagerBypass)

- [ ] **Step 1: 채널 그룹 추가/제거 시 — 그룹 멤버 전체에게 발화**

`groups/route.ts` POST handler 마지막:

```ts
const groupMembers = await prisma.groupMember.findMany({
  where: { groupId: { in: validGroups.map((g) => g.id) } },
  select: { userId: true },
});
emitChannelAccessChanged(getIo(), groupMembers.map((m) => m.userId));
```

`groups/[groupId]/route.ts` DELETE handler 마지막에 동일.

- [ ] **Step 2: 채널 user 멤버 추가/제거 시**

`members/route.ts` POST/DELETE handler에 `emitChannelAccessChanged(getIo(), [userId])`.

- [ ] **Step 3: PATCH allowManagerBypass 시**

`channels/[channelId]/route.ts` PATCH handler에서 allowManagerBypass 변경되면 클래스의 INSTRUCTOR/ASSISTANT/MANAGER 전체에게:

```ts
if (parsed.data.allowManagerBypass !== undefined) {
  const managers = await prisma.enrollment.findMany({
    where: { classId: channel.classId, role: { in: ['INSTRUCTOR','ASSISTANT','MANAGER'] } },
    select: { userId: true },
  });
  emitChannelAccessChanged(getIo(), managers.map((m) => m.userId));
}
```

- [ ] **Step 4: typecheck + Commit**

```bash
cd apps/web && ./node_modules/.bin/tsc --noEmit
git add apps/web/src/app/api/v1/channels/
git commit -m "feat(socket): emit channel:access:changed on channel access changes"
```

---

### Task 5.4: 클라이언트 수신 — AppShell

**Files:**
- Modify: `apps/web/src/components/layout/AppShell.tsx`

- [ ] **Step 1: socket on handler 추가**

기존 socket useEffect에 추가:

```ts
useEffect(() => {
  if (!socket) return;
  function onAccessChanged() {
    window.dispatchEvent(new Event('campfire:channels:refetch'));
  }
  socket.on('channel:access:changed', onAccessChanged);
  return () => { socket.off('channel:access:changed', onAccessChanged); };
}, [socket]);
```

- [ ] **Step 2: 수동 검증**

```bash
pnpm dev > /tmp/dev.log 2>&1 &
sleep 8
```

브라우저 2개 탭 (서로 다른 사용자):
- 탭 A: STUDENT 1, 그룹 X에 미소속
- 탭 B: 관리자가 그룹 X에 STUDENT 1 추가
- 탭 A 사이드바에서 그룹 X 연결된 채널이 즉시 나타나는지

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(socket): client refetches channels on channel:access:changed"
```

---

### Task 5.5: PR 5 push + 머지 + 배포

```bash
pnpm verify 2>&1 | tail -10
git push -u origin feature/private-channels-5-socket
gh pr create --title "feat(socket): 그룹·멤버 변동 시 채널 접근 즉시 반영" \
  --body "PR 5/6 — channel:access:changed 이벤트 발화/처리. Spec 7."
gh pr merge --squash --auto
git fetch origin && git checkout main && git reset --hard origin/main
rm -rf /tmp/campfire-deploy.lock.d
bash infra/deploy.sh 152.70.246.166 2>&1 | tee /tmp/deploy-private-5.log | tail -20
```

Expected: "✅ 배포 완료".

---

## PR 6: Admin Audit 페이지

### Task 6.1: 브랜치 + GET /api/v1/admin/private-channels

**Files:**
- Create: `apps/web/src/app/api/v1/admin/private-channels/route.ts`

- [ ] **Step 1: 브랜치**

```bash
git checkout main && git pull origin main
git checkout -b feature/private-channels-6-admin-audit
```

- [ ] **Step 2: route 작성**

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const url = new URL(req.url);
  const classIdFilter = url.searchParams.get('classId') ?? undefined;
  const onlyBypassOff = url.searchParams.get('onlyBypassOff') === 'true';

  const channels = await prisma.channel.findMany({
    where: {
      isPrivate: true,
      ...(classIdFilter && { classId: classIdFilter }),
      ...(onlyBypassOff && { allowManagerBypass: false }),
    },
    include: {
      class: { select: { id: true, name: true, cohort: true } },
      _count: { select: { members: true, channelGroups: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });

  return NextResponse.json({
    data: channels.map((c) => ({
      id: c.id, name: c.name,
      classId: c.classId, className: c.class.name,
      cohort: c.class.cohort,
      allowManagerBypass: c.allowManagerBypass,
      memberCount: c._count.members,
      groupCount: c._count.channelGroups,
      createdAt: c.createdAt,
    })),
  });
});
```

- [ ] **Step 3: typecheck + Commit**

```bash
cd apps/web && ./node_modules/.bin/tsc --noEmit
git add apps/web/src/app/api/v1/admin/private-channels/
git commit -m "feat(api): GET /admin/private-channels"
```

---

### Task 6.2: 강제 삭제 endpoint

**Files:**
- Create: `apps/web/src/app/api/v1/admin/private-channels/[channelId]/route.ts`

- [ ] **Step 1: route 작성**

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';

export const DELETE = withErrorHandler(async (
  _req: Request, { params }: { params: Promise<{ channelId: string }> },
) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN' } }, { status: 403 });
  }
  const { channelId } = await params;

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { id: true, name: true, classId: true, isPrivate: true, allowManagerBypass: true },
  });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
  }

  await prisma.channel.delete({ where: { id: channelId } });
  await logAudit({
    userId: session.user.id,
    action: 'ADMIN_DELETE_PRIVATE_CHANNEL',
    target: `channel:${channelId}`,
    details: {
      channelName: channel.name, classId: channel.classId,
      allowManagerBypass: channel.allowManagerBypass,
    },
  });

  return NextResponse.json({ data: { deleted: channelId } });
});
```

- [ ] **Step 2: Commit**

```bash
git add apps/web/src/app/api/v1/admin/private-channels/[channelId]/
git commit -m "feat(api): admin force-delete private channel + audit log"
```

---

### Task 6.3: Admin audit 페이지 UI

**Files:**
- Create: `apps/admin/src/app/private-channels/page.tsx`

- [ ] **Step 1: 페이지 작성**

```tsx
'use client';

import { useEffect, useState } from 'react';

interface PrivateChannel {
  id: string; name: string;
  classId: string; className: string; cohort: number;
  allowManagerBypass: boolean;
  memberCount: number; groupCount: number;
  createdAt: string;
}

export default function PrivateChannelsAuditPage() {
  const [channels, setChannels] = useState<PrivateChannel[]>([]);
  const [onlyBypassOff, setOnlyBypassOff] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setLoading(true);
      const url = `/api/v1/admin/private-channels${onlyBypassOff ? '?onlyBypassOff=true' : ''}`;
      const res = await fetch(url);
      if (res.ok) {
        const json = await res.json();
        setChannels(json.data);
      }
      setLoading(false);
    }
    load();
  }, [onlyBypassOff]);

  async function forceDelete(channelId: string, name: string) {
    if (!confirm(`정말 채널 "${name}"을(를) 삭제하시겠습니까?`)) return;
    const res = await fetch(`/api/v1/admin/private-channels/${channelId}`, { method: 'DELETE' });
    if (res.ok) {
      setChannels((prev) => prev.filter((c) => c.id !== channelId));
    } else {
      alert('삭제 실패');
    }
  }

  return (
    <div className="p-6">
      <h1 className="mb-4 text-2xl font-bold">비밀 채널 audit</h1>
      <label className="mb-4 flex items-center gap-2 text-sm">
        <input
          type="checkbox" checked={onlyBypassOff}
          onChange={(e) => setOnlyBypassOff(e.target.checked)}
        />
        관리자 자동 접근 OFF 채널만 보기
      </label>
      {loading ? (
        <div>Loading…</div>
      ) : (
        <table className="w-full text-sm">
          <thead className="border-b text-left text-zinc-500">
            <tr>
              <th className="py-2">채널명</th>
              <th>클래스</th>
              <th>우회</th>
              <th>사용자</th>
              <th>그룹</th>
              <th>생성일</th>
              <th>액션</th>
            </tr>
          </thead>
          <tbody>
            {channels.map((c) => (
              <tr key={c.id} className="border-b">
                <td className="py-2">#{c.name}</td>
                <td>{c.className} (기수 {c.cohort})</td>
                <td>
                  <span className={c.allowManagerBypass ? 'text-green-600' : 'text-red-600'}>
                    {c.allowManagerBypass ? 'ON' : 'OFF'}
                  </span>
                </td>
                <td>{c.memberCount}</td>
                <td>{c.groupCount}</td>
                <td>{new Date(c.createdAt).toLocaleDateString('ko-KR')}</td>
                <td>
                  <button
                    onClick={() => forceDelete(c.id, c.name)}
                    className="rounded bg-red-500 px-2 py-1 text-xs text-white hover:bg-red-600"
                  >
                    강제 삭제
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
```

- [ ] **Step 2: admin sidebar/nav에 링크 추가**

`apps/admin/src/app/`의 sidebar 또는 nav 컴포넌트 (existing pattern 따라 — 예: `apps/admin/src/components/AdminSidebar.tsx`)에 새 메뉴 항목:

```tsx
<Link href="/private-channels">비밀 채널 audit</Link>
```

(구체 위치는 코드베이스 패턴 확인 후 적용.)

- [ ] **Step 3: typecheck + Commit**

```bash
cd apps/admin && ./node_modules/.bin/tsc --noEmit
git add apps/admin/src/
git commit -m "feat(admin): private channels audit page"
```

---

### Task 6.4: PR 6 push + 머지 + 배포

```bash
pnpm verify 2>&1 | tail -10
git push -u origin feature/private-channels-6-admin-audit
gh pr create --title "feat(admin): 비밀 채널 audit 페이지" \
  --body "PR 6/6 — admin 전용 비밀 채널 일람 + 강제 삭제 (AuditLog 기록). Spec 6.4 + 11."
gh pr merge --squash --auto
git fetch origin && git checkout main && git reset --hard origin/main
rm -rf /tmp/campfire-deploy.lock.d
bash infra/deploy.sh 152.70.246.166 2>&1 | tee /tmp/deploy-private-6.log | tail -20
```

Expected: "✅ 배포 완료".

---

## 운영 검증 시나리오 (전체 6 PR 머지 후)

- [ ] **시나리오 1: 그룹 단위 접근** — INSTRUCTOR가 "그룹 X" 연결된 비밀 채널 생성 → STUDENT를 그룹 X에 추가 → 사이드바에 채널 즉시 나타남 + 메시지 정상 송수신
- [ ] **시나리오 2: bypass OFF + 메타 통제** — INSTRUCTOR A가 bypass OFF 채널 생성, 본인만 멤버 → INSTRUCTOR B 로그인 → 채널 사이드바 보임 + 클릭 시 plate + [자동 접근 켜기]로 토글 ON → 메시지 정상 노출
- [ ] **시나리오 3: 멘토는 자동 우회 미적용** — MENTOR 로그인 시 bypass ON 채널이지만 멤버/그룹 미해당이면 사이드바에 안 보임
- [ ] **시나리오 4: URL 직접 접근** — STUDENT 비멤버 비그룹으로 비밀 채널 URL → toast + 루트 redirect
- [ ] **시나리오 5: admin audit 강제 삭제** — ADMIN이 audit 페이지 진입 → bypass OFF 필터 → 강제 삭제 → AuditLog 기록 확인

---

## Self-Review Notes (작성 후 자체 점검)

**Spec coverage:**
- Section 2 (결정 11건): #1~#11 모두 task로 매핑됨 (#1 Live → Task 1.1 schema, #2 토글 → Task 2.5 PATCH + 1.1 schema, #3 MENTOR → 1.2 분기, #4 생성 권한 → 2.5 PATCH 가드, #5 1단계 모달 → 3.1~3.3, #6 통합 검색 → 3.2/3.4, #7 사이드바 미니멀 → 코드 변경 없음(기존 유지), #8 URL → 4.3, #9 메타·콘텐츠 분리 → 1.2/1.3, #10 토글 양방향 → 2.5, #11 admin audit → 6.1~6.3).
- Section 4 (canManageChannelMeta / canAccessChannelContent): Task 1.2, 1.3, 1.7 (shared 패키지 이전).
- Section 5 (API 변경): Task 2.1~2.5 (POST 확장, /access, /groups POST/DELETE, PATCH allowManagerBypass).
- Section 6 (UI): Task 3.1~3.4 (생성·멤버 모달), Task 4.1~4.3 (plate + URL), Task 6.3 (admin).
- Section 7 (Socket): Task 5.1~5.4.
- Section 8 (마이그레이션 안전): Task 1.1 default true backfill.
- Section 9 (테스트): Task 1.2/1.3 (단위 매트릭스), Task 2.6 (API 통합). E2E는 운영 검증 시나리오로 위임.

**Type consistency:**
- `canManageChannelMeta`, `canAccessChannelContent` — 모든 task에서 동일 이름.
- `ChannelAccessContext` 필드 (channelId, userId, classId, enrollment, userRole) — 일관.
- `ChannelDto.canAccessContent`, `ChannelDto.allowManagerBypass` — Task 1.6에서 정의, 3.x·4.x에서 사용.
- `emitChannelAccessChanged(io, userIds)` — Task 5.1에서 정의, 5.2~5.3에서 사용.
- 이벤트명 `channel:access:changed` — 일관.

**Placeholder scan:**
- "기존 select 절 유지" Task 1.6 — 실제 구현 시 현재 select 문 보존 의미. 명확.
- Task 3.4 Step 4의 `canEdit prop 전달` — 구체 호출처 위치는 코드베이스 확인 후 결정 명시.
- Task 5.1 `getIo()` — 기존 socket 발화 패턴 참고 명시. 코드베이스 패턴 의존이라 정확한 import 위치는 구현 시 확인.

위 3개는 환경 의존 정보이며 구현자가 즉시 확인 가능한 정도로 충분히 가이드됨. 추가 보강 불필요.
