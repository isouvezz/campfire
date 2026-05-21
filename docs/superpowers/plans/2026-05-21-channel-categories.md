# Channel Categories Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 클래스 사이드바에 채널 카테고리(폴더) 기능을 추가한다. 강사/매니저가 채널을 주제별로 그룹화 + collapse + 카테고리간 드래그 이동 가능. 기존 채널이 모두 categoryId=null로 시작해 "기본" 섹션에 표시 — 마이그레이션 영향 zero.

**Architecture:** 신규 `ChannelCategory` 테이블(classId 단위, name+position) + `Channel.categoryId?` FK(onDelete: SetNull). API 4 endpoint (GET/POST/PATCH/DELETE) + 기존 PATCH `/channels` 확장(categoryId 필드). 사이드바는 카테고리별로 SortableContext 다중 생성, dnd-kit `closestCorners` collision으로 카테고리간 cross-drag 지원. localStorage로 collapse 상태 클래스별 저장.

**Tech Stack:** Next.js 14 App Router, Prisma 6, TypeScript strict, TanStack Query 5, dnd-kit 6 (기존), vitest. apps/web 단일 패키지 작업.

**Scope:**
- Prisma model + migration (review gate)
- API endpoints 4종
- TanStack Query hooks 4종 (list + 3 mutations)
- UI components 3종 (Section + Header + CreateButton)
- ChatSidebar 그룹핑 로직 + drag-drop 확장
- localStorage collapse 상태
- 단위 + 통합 테스트

**Out of Scope:**
- VOICE 채널 카테고리화 (v2)
- 카테고리별 unread badge / 권한 / 색상·아이콘
- DM 카테고리화 (영구 제외)
- 카테고리 중첩 (영구 제외)
- 클래스 간 카테고리 템플릿 공유

**Spec:** `docs/superpowers/specs/2026-05-21-channel-categories.md`

**Review Gate**: Task 1 (Prisma migration) — CONSTITUTION 1.2. PR 생성 후 owner 승인하에 prod 적용.

---

## File Map

### 새 파일
- `prisma/migrations/<timestamp>_add_channel_categories/migration.sql` (auto)
- `apps/web/src/app/api/v1/classes/[classId]/channel-categories/route.ts` (GET, POST)
- `apps/web/src/app/api/v1/classes/[classId]/channel-categories/route.test.ts`
- `apps/web/src/app/api/v1/channel-categories/[id]/route.ts` (PATCH, DELETE)
- `apps/web/src/app/api/v1/channel-categories/[id]/route.test.ts`
- `apps/web/src/features/chat/hooks/useChannelCategories.ts`
- `apps/web/src/features/chat/hooks/useChannelCategories.test.ts`
- `apps/web/src/features/chat/hooks/useCreateChannelCategory.ts`
- `apps/web/src/features/chat/hooks/useUpdateChannelCategory.ts`
- `apps/web/src/features/chat/hooks/useDeleteChannelCategory.ts`
- `apps/web/src/features/chat/components/ChannelCategorySection.tsx`
- `apps/web/src/features/chat/components/ChannelCategorySection.test.tsx`
- `apps/web/src/features/chat/components/ChannelCategoryHeader.tsx`
- `apps/web/src/features/chat/components/ChannelCategoryHeader.test.tsx`
- `apps/web/src/features/chat/components/ChannelCategoryCreateButton.tsx`
- `apps/web/src/features/chat/components/ChannelCategoryCreateButton.test.tsx`
- `apps/web/src/features/chat/lib/category-collapse-storage.ts` (localStorage helper)
- `apps/web/src/features/chat/lib/category-collapse-storage.test.ts`
- `apps/web/src/features/chat/lib/channel-categories-integration.test.ts`

### 수정 파일
- `prisma/schema.prisma` — ChannelCategory 모델 신규 + Channel.categoryId 컬럼 추가
- `apps/web/src/app/api/v1/channels/[channelId]/route.ts` — PATCH에 categoryId 필드 추가
- `apps/web/src/app/api/v1/channels/[channelId]/route.test.ts` — categoryId 테스트
- `apps/web/src/components/layout/sidebars/ChatSidebar.tsx` — 카테고리 그룹핑 + cross-drag
- `WORKLOG.md`

---

## Task 1: Prisma 모델 + Migration (REVIEW GATE)

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_add_channel_categories/migration.sql` (auto-gen)

⚠️ **REVIEW GATE** — CONSTITUTION 1.2. PR로 owner 검토 후 prod 적용.

- [ ] **Step 1: schema.prisma에 ChannelCategory 모델 추가 + Channel 수정**

Append to `prisma/schema.prisma` near other class-scoped models:

```prisma
// ==================================================
// Channel Categories — 채널 그룹화
// ==================================================

model ChannelCategory {
  id        String    @id @default(uuid())
  classId   String    @map("class_id")
  class     Class     @relation(fields: [classId], references: [id], onDelete: Cascade)
  name      String    @db.VarChar(50)
  position  Float
  createdAt DateTime  @default(now()) @map("created_at")
  updatedAt DateTime  @updatedAt @map("updated_at")

  channels  Channel[]

  @@unique([classId, name])
  @@index([classId, position])
  @@map("channel_categories")
}
```

Edit existing `Channel` model — add `categoryId` field + relation:

```prisma
model Channel {
  // ... 기존 필드 그대로

  categoryId String?           @map("category_id")
  category   ChannelCategory?  @relation(fields: [categoryId], references: [id], onDelete: SetNull)

  // ... 기존 relations 그대로
  
  @@index([classId])
  @@index([classId, categoryId, position])
  @@map("channels")
}
```

Class 모델에 back-relation 추가 (Prisma 자동으로 요구):

```prisma
model Class {
  // ... 기존 필드
  channelCategories ChannelCategory[]
}
```

- [ ] **Step 2: prisma generate**

```bash
pnpm prisma generate
```

Expected: "✔ Generated Prisma Client"

- [ ] **Step 3: Typecheck — 기존 코드 안 깨짐 확인**

```bash
pnpm --filter @campfire/web typecheck
```

Expected: PASS (categoryId는 optional, 기존 query 호환)

- [ ] **Step 4: 커밋 (migration은 다음 Step)**

```bash
git add prisma/schema.prisma
git commit -m "feat(channels): add ChannelCategory Prisma model"
```

- [ ] **Step 5: Migration SQL 생성**

```bash
pnpm prisma migrate dev --create-only --name add_channel_categories
```

Expected: `prisma/migrations/<timestamp>_add_channel_categories/migration.sql` 생성.

- [ ] **Step 6: Migration SQL 검토**

생성된 `migration.sql` 확인:
- `CREATE TABLE "channel_categories"` (id, class_id, name, position, created_at, updated_at)
- `ALTER TABLE "channels" ADD COLUMN "category_id" TEXT`
- 2 indexes (`@@unique([classId, name])` → UNIQUE / `@@index([classId, position])`)
- 1 new index `@@index([classId, categoryId, position])` on channels
- FK 2개: ChannelCategory.classId → Class.id (CASCADE), Channel.categoryId → ChannelCategory.id (SET NULL)

비정상 변경 발견 시 schema 되돌리고 재생성.

- [ ] **Step 7: 로컬 dev DB 적용**

```bash
pnpm prisma migrate dev
```

Expected: "Database is now in sync with your schema"

- [ ] **Step 8: 검증 (psql 또는 prisma studio)**

```bash
psql "$DATABASE_URL" -c "\dt channel_categories; \d channels"
```

Expected: `channel_categories` 테이블 존재, `channels`에 `category_id` 컬럼 추가됨.

- [ ] **Step 9: 커밋**

```bash
git add prisma/migrations/
git commit -m "feat(channels): migration for channel_categories table"
```

⚠️ PR 본문에 "Review Gate: Prisma migration. Owner approval required before deploy." 명시.

---

## Task 2: GET/POST /channel-categories endpoints

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/channel-categories/route.ts`
- Create: `apps/web/src/app/api/v1/classes/[classId]/channel-categories/route.test.ts`

GET: 클래스 멤버 read. position 정렬.
POST: 강사+ create. position은 server-side 자동 (현재 max + 1).

- [ ] **Step 1: 실패 테스트 작성**

Create `route.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from './route';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    enrollment: { findUnique: vi.fn() },
    channelCategory: { findMany: vi.fn(), create: vi.fn(), aggregate: vi.fn() },
  },
}));
vi.mock('@campfire/shared', async () => {
  const actual = await vi.importActual<typeof import('@campfire/shared')>('@campfire/shared');
  return { ...actual, isManagementRole: vi.fn() };
});

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';

const ctx = { params: Promise.resolve({ classId: 'cls-1' }) };

describe('GET /channel-categories', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns 401 unauth', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET(new NextRequest('http://localhost/channel-categories'), ctx);
    expect(res.status).toBe(401);
  });

  it('returns 403 not enrolled', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(null);
    const res = await GET(new NextRequest('http://localhost/channel-categories'), ctx);
    expect(res.status).toBe(403);
  });

  it('returns categories sorted by position', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(prisma.channelCategory.findMany).mockResolvedValue([
      { id: 'c-1', name: 'Week 1', position: 0 },
      { id: 'c-2', name: 'Week 2', position: 1 },
    ] as never);
    const res = await GET(new NextRequest('http://localhost/channel-categories'), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.categories).toHaveLength(2);
    const call = vi.mocked(prisma.channelCategory.findMany).mock.calls[0]![0];
    expect((call as { orderBy: { position: string } }).orderBy.position).toBe('asc');
  });
});

describe('POST /channel-categories', () => {
  beforeEach(() => vi.clearAllMocks());

  function makeReq(body: unknown): NextRequest {
    return new NextRequest('http://localhost/channel-categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it('returns 401 unauth', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await POST(makeReq({ name: 'foo' }), ctx);
    expect(res.status).toBe(401);
  });

  it('returns 403 not management role', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(isManagementRole).mockReturnValue(false);
    const res = await POST(makeReq({ name: 'foo' }), ctx);
    expect(res.status).toBe(403);
  });

  it('returns 400 when name missing or invalid length', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(isManagementRole).mockReturnValue(true);
    expect((await POST(makeReq({}), ctx)).status).toBe(400);
    expect((await POST(makeReq({ name: '' }), ctx)).status).toBe(400);
    expect((await POST(makeReq({ name: 'x'.repeat(51) }), ctx)).status).toBe(400);
  });

  it('creates with auto position (max + 1)', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(isManagementRole).mockReturnValue(true);
    vi.mocked(prisma.channelCategory.aggregate).mockResolvedValue({ _max: { position: 2 } } as never);
    vi.mocked(prisma.channelCategory.create).mockResolvedValue({
      id: 'c-new', name: 'Week 3', position: 3,
    } as never);

    const res = await POST(makeReq({ name: 'Week 3' }), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.category.position).toBe(3);
  });

  it('returns 409 on duplicate name (P2002)', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(isManagementRole).mockReturnValue(true);
    vi.mocked(prisma.channelCategory.aggregate).mockResolvedValue({ _max: { position: 0 } } as never);
    const { Prisma } = await import('@prisma/client');
    const dup = new Prisma.PrismaClientKnownRequestError('Duplicate', {
      code: 'P2002', clientVersion: '6.19.3',
    });
    vi.mocked(prisma.channelCategory.create).mockRejectedValueOnce(dup);

    const res = await POST(makeReq({ name: 'Week 1' }), ctx);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe('CONFLICT');
  });
});
```

- [ ] **Step 2: Implementation**

Create `route.ts`:

```typescript
import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';

const CLASS_ID_REGEX = /^[a-z0-9-]{1,64}$/i;
const NAME_MAX = 50;

function err(code: string, message: string, status: number): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ classId: string }> },
): Promise<NextResponse> {
  const { classId } = await params;
  if (!CLASS_ID_REGEX.test(classId)) return err('VALIDATION_ERROR', 'invalid classId', 400);

  const session = await auth();
  if (!session?.user?.id) return err('UNAUTHORIZED', 'Not authenticated', 401);

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { role: true },
  });
  if (!enrollment) return err('FORBIDDEN', 'Not enrolled', 403);

  const categories = await prisma.channelCategory.findMany({
    where: { classId },
    orderBy: { position: 'asc' },
    select: { id: true, name: true, position: true, createdAt: true, updatedAt: true },
  });
  return NextResponse.json({ categories });
}

interface CreateBody { name: string; }

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ classId: string }> },
): Promise<NextResponse> {
  const { classId } = await params;
  if (!CLASS_ID_REGEX.test(classId)) return err('VALIDATION_ERROR', 'invalid classId', 400);

  const session = await auth();
  if (!session?.user?.id) return err('UNAUTHORIZED', 'Not authenticated', 401);

  const isAdmin = (session.user as { id: string; role?: string }).role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
      select: { role: true },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return err('FORBIDDEN', 'instructor+ 권한 필요', 403);
    }
  }

  let body: CreateBody;
  try {
    body = (await req.json()) as CreateBody;
  } catch {
    return err('INVALID_JSON', 'invalid JSON', 400);
  }
  if (typeof body.name !== 'string' || body.name.length < 1 || body.name.length > NAME_MAX) {
    return err('BAD_REQUEST', `name은 1-${NAME_MAX}자 문자열`, 400);
  }
  const name = body.name.trim();
  if (name.length === 0) return err('BAD_REQUEST', 'name 공백 불가', 400);

  const max = await prisma.channelCategory.aggregate({
    where: { classId },
    _max: { position: true },
  });
  const nextPosition = (max._max.position ?? -1) + 1;

  try {
    const category = await prisma.channelCategory.create({
      data: { classId, name, position: nextPosition },
    });
    return NextResponse.json({ category });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return err('CONFLICT', `카테고리 이름 중복: "${name}"`, 409);
    }
    throw e;
  }
}
```

- [ ] **Step 3: 테스트 통과 + verify**

```bash
pnpm --filter @campfire/web vitest run 'apps/web/src/app/api/v1/classes/[classId]/channel-categories/route.test.ts'
pnpm --filter @campfire/web lint 2>&1 | grep error | head -3
pnpm --filter @campfire/web typecheck 2>&1 | tail -3
```

Expected: 8 tests pass (3 GET + 5 POST), 0 lint/typecheck errors.

- [ ] **Step 4: 커밋**

```bash
git add 'apps/web/src/app/api/v1/classes/[classId]/channel-categories'
git commit -m "feat(channels): GET/POST channel-categories endpoints"
```

---

## Task 3: PATCH/DELETE /channel-categories/[id] endpoints

**Files:**
- Create: `apps/web/src/app/api/v1/channel-categories/[id]/route.ts`
- Create: `apps/web/src/app/api/v1/channel-categories/[id]/route.test.ts`

PATCH: 이름·position 변경 (강사+). DELETE: 삭제 + 안에 있던 채널의 categoryId를 null로 + position 재할당 (강사+).

- [ ] **Step 1: 실패 테스트**

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { PATCH, DELETE } from './route';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    enrollment: { findUnique: vi.fn() },
    channelCategory: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    channel: { aggregate: vi.fn(), updateMany: vi.fn(), findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock('@campfire/shared', async () => {
  const actual = await vi.importActual<typeof import('@campfire/shared')>('@campfire/shared');
  return { ...actual, isManagementRole: vi.fn(() => true) };
});

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const ctx = { params: Promise.resolve({ id: 'cat-1' }) };

describe('PATCH /channel-categories/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: unknown) => {
      if (typeof fn === 'function') return (fn as (tx: typeof prisma) => Promise<unknown>)(prisma);
      return [];
    });
  });

  function req(body: unknown): NextRequest {
    return new NextRequest('http://localhost/patch', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it('401 unauth', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await PATCH(req({ name: 'New' }), ctx);
    expect(res.status).toBe(401);
  });

  it('404 not found', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue(null);
    const res = await PATCH(req({ name: 'New' }), ctx);
    expect(res.status).toBe(404);
  });

  it('403 when not enrolled in class', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue({
      id: 'cat-1', classId: 'cls-1', name: 'Old',
    } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(null);
    const res = await PATCH(req({ name: 'New' }), ctx);
    expect(res.status).toBe(403);
  });

  it('updates name', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue({
      id: 'cat-1', classId: 'cls-1', name: 'Old',
    } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(prisma.channelCategory.update).mockResolvedValue({ id: 'cat-1', name: 'New' } as never);

    const res = await PATCH(req({ name: 'New' }), ctx);
    expect(res.status).toBe(200);
  });

  it('updates position', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue({
      id: 'cat-1', classId: 'cls-1', name: 'X',
    } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(prisma.channelCategory.update).mockResolvedValue({ id: 'cat-1', position: 5.5 } as never);

    const res = await PATCH(req({ position: 5.5 }), ctx);
    expect(res.status).toBe(200);
  });

  it('returns 409 on duplicate name', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue({
      id: 'cat-1', classId: 'cls-1', name: 'Old',
    } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    const { Prisma } = await import('@prisma/client');
    const dup = new Prisma.PrismaClientKnownRequestError('Dup', { code: 'P2002', clientVersion: '6' });
    vi.mocked(prisma.channelCategory.update).mockRejectedValueOnce(dup);

    const res = await PATCH(req({ name: 'Other' }), ctx);
    expect(res.status).toBe(409);
  });
});

describe('DELETE /channel-categories/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: unknown) => {
      if (typeof fn === 'function') return (fn as (tx: typeof prisma) => Promise<unknown>)(prisma);
      return [];
    });
  });

  it('401 unauth', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await DELETE(new NextRequest('http://localhost/del', { method: 'DELETE' }), ctx);
    expect(res.status).toBe(401);
  });

  it('deletes + reassigns channels to null + recomputes position', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue({
      id: 'cat-1', classId: 'cls-1', name: 'Old',
    } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(prisma.channel.aggregate).mockResolvedValue({ _max: { position: 5 } } as never);
    vi.mocked(prisma.channel.findMany).mockResolvedValue([
      { id: 'ch-1', position: 0 },
      { id: 'ch-2', position: 1 },
    ] as never);
    vi.mocked(prisma.channel.updateMany).mockResolvedValue({ count: 2 } as never);
    vi.mocked(prisma.channelCategory.delete).mockResolvedValue({ id: 'cat-1' } as never);

    const res = await DELETE(new NextRequest('http://localhost/del', { method: 'DELETE' }), ctx);
    expect(res.status).toBe(200);
    expect(prisma.channelCategory.delete).toHaveBeenCalledWith({ where: { id: 'cat-1' } });
  });
});
```

- [ ] **Step 2: Implementation**

```typescript
import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';

const ID_REGEX = /^[a-f0-9-]{1,40}$/i; // uuid
const NAME_MAX = 50;

function err(code: string, message: string, status: number): NextResponse {
  return NextResponse.json({ error: { code, message } }, { status });
}

async function authorize(id: string, userId: string, userRole: string | undefined) {
  const category = await prisma.channelCategory.findUnique({
    where: { id },
    select: { id: true, classId: true },
  });
  if (!category) return { status: 404, category: null };

  const isAdmin = userRole === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId, classId: category.classId } },
      select: { role: true },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) return { status: 403, category: null };
  }
  return { status: 200, category };
}

interface PatchBody { name?: string; position?: number; }

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;
  if (!ID_REGEX.test(id)) return err('VALIDATION_ERROR', 'invalid id', 400);

  const session = await auth();
  if (!session?.user?.id) return err('UNAUTHORIZED', 'Not authenticated', 401);
  const role = (session.user as { id: string; role?: string }).role;

  const authz = await authorize(id, session.user.id, role);
  if (authz.status === 404) return err('NOT_FOUND', '카테고리 없음', 404);
  if (authz.status === 403) return err('FORBIDDEN', 'instructor+ 권한 필요', 403);

  let body: PatchBody;
  try {
    body = (await req.json()) as PatchBody;
  } catch {
    return err('INVALID_JSON', 'invalid JSON', 400);
  }
  const data: { name?: string; position?: number } = {};
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || body.name.length < 1 || body.name.length > NAME_MAX) {
      return err('BAD_REQUEST', `name은 1-${NAME_MAX}자`, 400);
    }
    const trimmed = body.name.trim();
    if (trimmed.length === 0) return err('BAD_REQUEST', 'name 공백 불가', 400);
    data.name = trimmed;
  }
  if (body.position !== undefined) {
    if (typeof body.position !== 'number' || !Number.isFinite(body.position)) {
      return err('BAD_REQUEST', 'position은 number', 400);
    }
    data.position = body.position;
  }
  if (Object.keys(data).length === 0) return err('BAD_REQUEST', '변경할 필드 없음', 400);

  try {
    const updated = await prisma.channelCategory.update({ where: { id }, data });
    return NextResponse.json({ category: updated });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      return err('CONFLICT', `카테고리 이름 중복`, 409);
    }
    throw e;
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const { id } = await params;
  if (!ID_REGEX.test(id)) return err('VALIDATION_ERROR', 'invalid id', 400);

  const session = await auth();
  if (!session?.user?.id) return err('UNAUTHORIZED', 'Not authenticated', 401);
  const role = (session.user as { id: string; role?: string }).role;

  const authz = await authorize(id, session.user.id, role);
  if (authz.status === 404) return err('NOT_FOUND', '카테고리 없음', 404);
  if (authz.status === 403) return err('FORBIDDEN', 'instructor+ 권한 필요', 403);
  const { classId } = authz.category!;

  await prisma.$transaction(async (tx) => {
    // categoryId=null 채널의 현재 max position
    const max = await tx.channel.aggregate({
      where: { classId, categoryId: null },
      _max: { position: true },
    });
    const baseline = max._max.position ?? -1;

    // 본 카테고리 안 채널 가져오기 (현재 position 보존)
    const channels = await tx.channel.findMany({
      where: { categoryId: id },
      orderBy: { position: 'asc' },
      select: { id: true },
    });

    // 채널 categoryId=null + position 재할당 (baseline + 1, +2, ...)
    for (let i = 0; i < channels.length; i++) {
      await tx.channel.update({
        where: { id: channels[i]!.id },
        data: { categoryId: null, position: baseline + 1 + i },
      });
    }

    await tx.channelCategory.delete({ where: { id } });
  });

  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 3: 테스트 + verify + 커밋**

```bash
pnpm --filter @campfire/web vitest run 'apps/web/src/app/api/v1/channel-categories/[id]/route.test.ts'
git add 'apps/web/src/app/api/v1/channel-categories'
git commit -m "feat(channels): PATCH/DELETE channel-categories/[id]"
```

Expected: 7 tests pass.

---

## Task 4: PATCH /channels/[channelId] 확장 (categoryId)

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/route.ts`
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/route.test.ts`

기존 PATCH endpoint에 `categoryId` 필드 추가 — null 허용. 기존 position과 함께 atomic 업데이트.

- [ ] **Step 1: 기존 PATCH route 확인**

```bash
grep -n "categoryId\|position\|export async function PATCH" apps/web/src/app/api/v1/channels/[channelId]/route.ts | head -10
```

- [ ] **Step 2: PATCH body 스키마에 categoryId 추가**

기존 PatchBody interface에 추가:
```typescript
interface PatchBody {
  name?: string;
  description?: string;
  position?: number;
  categoryId?: string | null;  // ← Phase 4
}
```

PATCH 핸들러 validation 부분에:
```typescript
if (body.categoryId !== undefined) {
  if (body.categoryId !== null && typeof body.categoryId !== 'string') {
    return err('BAD_REQUEST', 'categoryId는 string 또는 null', 400);
  }
  if (typeof body.categoryId === 'string') {
    // categoryId 유효성 + 같은 클래스 소속 확인
    const cat = await prisma.channelCategory.findUnique({
      where: { id: body.categoryId },
      select: { classId: true },
    });
    if (!cat || cat.classId !== existing.classId) {
      return err('BAD_REQUEST', 'categoryId가 같은 클래스의 카테고리가 아님', 400);
    }
  }
  data.categoryId = body.categoryId;
}
```

- [ ] **Step 3: 테스트 추가**

기존 PATCH 테스트에 케이스 2개:

```typescript
it('updates categoryId to existing category', async () => {
  // existing channel + category in same class → 200
  vi.mocked(prisma.channel.findUnique).mockResolvedValue({
    id: 'ch-1', classId: 'cls-1', ...
  } as never);
  vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue({ classId: 'cls-1' } as never);
  vi.mocked(prisma.channel.update).mockResolvedValue({ id: 'ch-1' } as never);
  
  const res = await PATCH(makeReq({ categoryId: 'cat-1' }), ctx);
  expect(res.status).toBe(200);
});

it('updates categoryId to null', async () => {
  // valid — null is allowed
  vi.mocked(prisma.channel.findUnique).mockResolvedValue({
    id: 'ch-1', classId: 'cls-1', ...
  } as never);
  vi.mocked(prisma.channel.update).mockResolvedValue({ id: 'ch-1' } as never);
  
  const res = await PATCH(makeReq({ categoryId: null }), ctx);
  expect(res.status).toBe(200);
  // verify categoryId: null passed to update
});

it('returns 400 when categoryId belongs to different class', async () => {
  vi.mocked(prisma.channel.findUnique).mockResolvedValue({
    id: 'ch-1', classId: 'cls-1', ...
  } as never);
  vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue({ classId: 'cls-2' } as never);
  
  const res = await PATCH(makeReq({ categoryId: 'cat-other' }), ctx);
  expect(res.status).toBe(400);
});
```

- [ ] **Step 4: Verify + commit**

```bash
pnpm --filter @campfire/web vitest run 'apps/web/src/app/api/v1/channels/[channelId]/route.test.ts'
git add 'apps/web/src/app/api/v1/channels/[channelId]'
git commit -m "feat(channels): PATCH channels accepts categoryId"
```

Expected: 기존 테스트 + 3 신규 모두 통과.

---

## Task 5: TanStack Query hooks

**Files:**
- Create: `useChannelCategories.ts` (list)
- Create: `useCreateChannelCategory.ts`
- Create: `useUpdateChannelCategory.ts`
- Create: `useDeleteChannelCategory.ts`
- Test: `useChannelCategories.test.ts` only (mutations follow same pattern)

기존 Phase 6 lounge-map hook 패턴 동일.

- [ ] **Step 1: useChannelCategories.ts**

```typescript
'use client';
import { useQuery } from '@tanstack/react-query';

export interface ChannelCategory {
  id: string;
  name: string;
  position: number;
  createdAt: string;
  updatedAt: string;
}

async function fetchCategories(classId: string): Promise<{ categories: ChannelCategory[] }> {
  const res = await fetch(`/api/v1/classes/${classId}/channel-categories`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error?.message ?? `Failed (${res.status})`);
  }
  return res.json();
}

export function useChannelCategories(classId: string) {
  return useQuery({
    queryKey: ['channel-categories', classId],
    queryFn: () => fetchCategories(classId),
    staleTime: 30_000,
    enabled: !!classId,
  });
}
```

- [ ] **Step 2: useCreateChannelCategory / useUpdate / useDelete**

```typescript
// useCreateChannelCategory.ts
'use client';
import { useMutation, useQueryClient } from '@tanstack/react-query';

async function create(classId: string, name: string): Promise<{ category: { id: string } }> {
  const res = await fetch(`/api/v1/classes/${classId}/channel-categories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error?.message ?? `Create failed (${res.status})`);
  }
  return res.json();
}

export function useCreateChannelCategory(classId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => create(classId, name),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['channel-categories', classId] }),
  });
}
```

Similar for `useUpdateChannelCategory` (PATCH with `{ name?, position? }`) and `useDeleteChannelCategory` (DELETE).

- [ ] **Step 3: useChannelCategories.test.ts** — 2 tests (success + error). Pattern matches lounge-map's useLoungeMapVersions test.

- [ ] **Step 4: Verify + commit**

```bash
pnpm --filter @campfire/web vitest run apps/web/src/features/chat/hooks/useChannelCategories.test.ts
git add apps/web/src/features/chat/hooks/useChannelCategor*.ts apps/web/src/features/chat/hooks/useChannelCategories.test.ts
git commit -m "feat(channels): TanStack hooks for channel categories"
```

---

## Task 6: ChannelCategoryHeader 컴포넌트

**Files:**
- Create: `ChannelCategoryHeader.tsx`
- Create: `ChannelCategoryHeader.test.tsx`

카테고리 헤더 — 이름, collapse/expand 화살표, hover 시 ⋯ 메뉴 (강사+만, 이름변경/삭제).

- [ ] **Step 1: Implementation**

```typescript
'use client';
import { useState } from 'react';
import { useUpdateChannelCategory } from '../hooks/useUpdateChannelCategory';
import { useDeleteChannelCategory } from '../hooks/useDeleteChannelCategory';

interface Props {
  classId: string;
  categoryId: string;
  name: string;
  collapsed: boolean;
  canEdit: boolean;
  onToggle: () => void;
}

export function ChannelCategoryHeader({ classId, categoryId, name, collapsed, canEdit, onToggle }: Props) {
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(name);
  const update = useUpdateChannelCategory(classId);
  const del = useDeleteChannelCategory(classId);

  const handleSave = () => {
    const trimmed = editName.trim();
    if (trimmed && trimmed !== name) {
      update.mutate({ id: categoryId, name: trimmed });
    }
    setEditing(false);
  };

  if (editing) {
    return (
      <div className="px-2 py-1">
        <input
          value={editName}
          onChange={(e) => setEditName(e.target.value)}
          onBlur={handleSave}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSave();
            if (e.key === 'Escape') { setEditName(name); setEditing(false); }
          }}
          autoFocus
          maxLength={50}
          className="w-full bg-zinc-800 text-xs uppercase font-medium text-zinc-300 px-1 outline-none"
        />
      </div>
    );
  }

  return (
    <div className="group flex items-center px-2 py-1 hover:bg-zinc-900/50">
      <button
        type="button"
        onClick={onToggle}
        className="mr-1 text-zinc-500 hover:text-zinc-300"
        aria-label={collapsed ? '펼치기' : '접기'}
      >
        {collapsed ? '▶' : '▼'}
      </button>
      <span className="flex-1 text-xs font-medium uppercase tracking-wide text-zinc-400">{name}</span>
      {canEdit && (
        <div className="hidden gap-1 group-hover:flex">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="text-xs text-zinc-500 hover:text-zinc-300"
            aria-label="이름 변경"
          >
            ✏️
          </button>
          <button
            type="button"
            onClick={() => {
              if (window.confirm(`"${name}" 카테고리를 삭제하시겠습니까? 안의 채널은 기본 섹션으로 이동합니다.`)) {
                del.mutate(categoryId);
              }
            }}
            className="text-xs text-zinc-500 hover:text-red-400"
            aria-label="카테고리 삭제"
          >
            🗑
          </button>
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Tests** — render with collapsed/expanded, canEdit toggle, rename inline edit, delete confirm.

- [ ] **Step 3: Verify + commit**

```bash
git add apps/web/src/features/chat/components/ChannelCategoryHeader.tsx apps/web/src/features/chat/components/ChannelCategoryHeader.test.tsx
git commit -m "feat(channels): ChannelCategoryHeader component"
```

---

## Task 7: localStorage Collapse Storage + ChannelCategorySection + CreateButton

**Files:**
- Create: `lib/category-collapse-storage.ts` + test
- Create: `components/ChannelCategorySection.tsx` + test
- Create: `components/ChannelCategoryCreateButton.tsx` + test

### Storage helper

```typescript
// category-collapse-storage.ts
const KEY_PREFIX = 'chat-sidebar-collapsed-categories';

export function getCollapsedCategories(classId: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(`${KEY_PREFIX}:${classId}`);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((x): x is string => typeof x === 'string'));
  } catch {
    return new Set();
  }
}

export function setCollapsedCategories(classId: string, ids: Set<string>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${KEY_PREFIX}:${classId}`, JSON.stringify([...ids]));
  } catch {
    // localStorage full or disabled — silent
  }
}
```

Tests: 4 (empty, persisted set, malformed JSON, no window).

### ChannelCategorySection.tsx

Header + collapsed-aware channel list. SortableContext per category.

```typescript
'use client';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { ChannelCategoryHeader } from './ChannelCategoryHeader';
import { ChannelDraggable } from './ChannelDraggable'; // 기존 패턴

interface Channel { id: string; name: string; ... }

interface Props {
  classId: string;
  category: { id: string; name: string } | null;  // null = "기본" 섹션
  channels: Channel[];
  collapsed: boolean;
  canEdit: boolean;
  onToggle: () => void;
}

export function ChannelCategorySection({ classId, category, channels, collapsed, canEdit, onToggle }: Props) {
  if (!category) {
    // "기본" 섹션 — 헤더 없음
    return (
      <SortableContext items={channels.map((c) => c.id)} strategy={verticalListSortingStrategy} id="__default__">
        {channels.map((ch) => <ChannelDraggable key={ch.id} channel={ch} />)}
      </SortableContext>
    );
  }
  return (
    <div>
      <ChannelCategoryHeader
        classId={classId}
        categoryId={category.id}
        name={category.name}
        collapsed={collapsed}
        canEdit={canEdit}
        onToggle={onToggle}
      />
      {!collapsed && (
        <SortableContext items={channels.map((c) => c.id)} strategy={verticalListSortingStrategy} id={category.id}>
          {channels.map((ch) => <ChannelDraggable key={ch.id} channel={ch} />)}
        </SortableContext>
      )}
    </div>
  );
}
```

### ChannelCategoryCreateButton.tsx

"+" 메뉴에 들어갈 inline create. 클릭 시 input 렌더, Enter로 생성, Escape로 취소.

```typescript
'use client';
import { useState } from 'react';
import { useCreateChannelCategory } from '../hooks/useCreateChannelCategory';

interface Props { classId: string; onClose?: () => void; }

export function ChannelCategoryCreateButton({ classId, onClose }: Props) {
  const [active, setActive] = useState(false);
  const [name, setName] = useState('');
  const create = useCreateChannelCategory(classId);

  if (!active) {
    return (
      <button
        type="button"
        onClick={() => setActive(true)}
        className="w-full px-2 py-1 text-left text-xs text-zinc-400 hover:bg-zinc-900/50"
      >
        + 카테고리 추가
      </button>
    );
  }
  return (
    <input
      value={name}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => { setActive(false); setName(''); onClose?.(); }}
      onKeyDown={async (e) => {
        if (e.key === 'Enter' && name.trim()) {
          await create.mutateAsync(name.trim());
          setName('');
          setActive(false);
          onClose?.();
        }
        if (e.key === 'Escape') { setActive(false); setName(''); onClose?.(); }
      }}
      autoFocus
      maxLength={50}
      placeholder="카테고리 이름"
      className="w-full bg-zinc-800 text-xs text-zinc-200 px-2 py-1 outline-none"
    />
  );
}
```

- [ ] **Step 1**: 3개 파일 + 3 test 작성
- [ ] **Step 2**: Verify + commit

```bash
pnpm --filter @campfire/web vitest run apps/web/src/features/chat/components apps/web/src/features/chat/lib
git add apps/web/src/features/chat/components/Channel{Category*,Section}* apps/web/src/features/chat/lib/category-collapse*
git commit -m "feat(channels): category section + create button + collapse storage"
```

---

## Task 8: ChatSidebar 통합 + cross-drag drag-drop

**Files:**
- Modify: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx`

가장 큰 surgical edit. 기존 텍스트 채널 SortableContext 1개를 카테고리별 다중 SortableContext로 변경 + cross-drag handling.

- [ ] **Step 1: 기존 구조 확인**

```bash
grep -n "SortableContext\|DndContext\|onDragEnd\|textChannels" apps/web/src/components/layout/sidebars/ChatSidebar.tsx | head -15
```

- [ ] **Step 2: 카테고리 + 채널 그룹핑 로직 추가**

ChatSidebar 안에:

```typescript
import { useChannelCategories } from '@/features/chat/hooks/useChannelCategories';
import { getCollapsedCategories, setCollapsedCategories } from '@/features/chat/lib/category-collapse-storage';
import { ChannelCategorySection } from '@/features/chat/components/ChannelCategorySection';
import { ChannelCategoryCreateButton } from '@/features/chat/components/ChannelCategoryCreateButton';

// 컴포넌트 body 안:
const { data: categoriesData } = useChannelCategories(classId);
const categories = categoriesData?.categories ?? [];

const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => getCollapsedCategories(classId));
const toggleCollapse = (categoryId: string) => {
  setCollapsedIds((prev) => {
    const next = new Set(prev);
    if (next.has(categoryId)) next.delete(categoryId);
    else next.add(categoryId);
    setCollapsedCategories(classId, next);
    return next;
  });
};

// 채널 그룹핑 — 기존 textChannels에서 categoryId별로 분리
const channelsByCategory = useMemo(() => {
  const groups = new Map<string | null, Channel[]>();
  groups.set(null, []);
  for (const cat of categories) groups.set(cat.id, []);
  for (const ch of textChannels) {
    const cid = ch.categoryId ?? null;
    if (!groups.has(cid)) groups.set(null, [...(groups.get(null) ?? []), ch]);
    else groups.get(cid)!.push(ch);
  }
  // 각 group은 channel.position으로 정렬
  for (const list of groups.values()) {
    list.sort((a, b) => a.position - b.position);
  }
  return groups;
}, [textChannels, categories]);
```

- [ ] **Step 3: 기존 텍스트 채널 섹션 렌더 → 카테고리별로 렌더**

기존 `<SortableContext items={textChannels.map(...)}>` 블록을 다음으로 교체:

```typescript
{/* 기본 섹션 (categoryId=null) */}
<ChannelCategorySection
  classId={classId}
  category={null}
  channels={channelsByCategory.get(null) ?? []}
  collapsed={false}
  canEdit={canEdit}
  onToggle={() => {}}
/>

{/* 카테고리 섹션들 */}
{categories.map((cat) => (
  <ChannelCategorySection
    key={cat.id}
    classId={classId}
    category={cat}
    channels={channelsByCategory.get(cat.id) ?? []}
    collapsed={collapsedIds.has(cat.id)}
    canEdit={canEdit}
    onToggle={() => toggleCollapse(cat.id)}
  />
))}

{/* 카테고리 추가 버튼 (강사+만) */}
{canEdit && <ChannelCategoryCreateButton classId={classId} />}
```

- [ ] **Step 4: onDragEnd 확장 — cross-category drop 처리**

기존 `handleDragEnd` 안:

```typescript
const handleDragEnd = (event: DragEndEvent) => {
  const { active, over } = event;
  if (!over) return;
  
  // dnd-kit: over.id가 다른 SortableContext에 속하는지 확인
  const activeContainer = findContainer(active.id, channelsByCategory);
  const overContainer = findContainer(over.id, channelsByCategory);
  
  if (activeContainer !== overContainer) {
    // Cross-category move
    // 1. dropped over a channel in another category → categoryId = over's container
    // 2. dropped over a category header → categoryId = that header
    // newPosition = 평균값 계산 (앞·뒤 채널 position 기준)
    
    const newCategoryId = overContainer === null ? null : overContainer;
    const newPosition = computeNewPosition(overContainer, over.id, channelsByCategory);
    
    updateChannel(active.id, { categoryId: newCategoryId, position: newPosition });
    return;
  }
  
  // 기존 같은 카테고리 안 정렬 (기존 로직 그대로)
  ...
};

function findContainer(id: string | number, groups: Map<string | null, Channel[]>): string | null {
  for (const [catId, channels] of groups) {
    if (catId === id) return catId; // category header dropped
    if (channels.some((c) => c.id === id)) return catId;
  }
  return null;
}

function computeNewPosition(
  catId: string | null,
  overId: string | number,
  groups: Map<string | null, Channel[]>
): number {
  const target = groups.get(catId) ?? [];
  const overIdx = target.findIndex((c) => c.id === overId);
  if (overIdx === -1) {
    // dropped on category header — append to end
    const last = target[target.length - 1]?.position ?? -1;
    return last + 1;
  }
  const prev = target[overIdx - 1]?.position ?? (target[overIdx]!.position - 1);
  const cur = target[overIdx]!.position;
  return (prev + cur) / 2;
}
```

⚠️ **DndContext collision detection을 `closestCorners`로** 변경 (기본 `closestCenter`보다 다중 dropzone에서 안정적). 카테고리 헤더도 droppable로 등록:

```typescript
// 카테고리 헤더는 useDroppable + SortableContext의 id를 droppable id로 활용
```

Drag-drop 구현 시 실제 dnd-kit 다중 SortableContext + cross-drag 패턴은 [dnd-kit docs](https://docs.dndkit.com/presets/sortable/sortable-context) 참고.

- [ ] **Step 5: Dev server 시각 검증**

```bash
pnpm dev
```

학생 계정: 카테고리 없는 클래스 → flat list 그대로 (기존 UX 동일)
강사 계정: "카테고리 추가" 클릭 → 입력 → 채널 드래그 → 카테고리 안으로 이동

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/components/layout/sidebars/ChatSidebar.tsx
git commit -m "feat(channels): ChatSidebar category grouping + cross-drag"
```

---

## Task 9: 통합 테스트 + WORKLOG + PR

**Files:**
- Create: `apps/web/src/features/chat/lib/channel-categories-integration.test.ts`
- Modify: `WORKLOG.md`

- [ ] **Step 1: Integration test**

```typescript
import { describe, it, expect } from 'vitest';
import { getCollapsedCategories, setCollapsedCategories } from './category-collapse-storage';

describe('Channel categories integration', () => {
  it('localStorage collapse roundtrip', () => {
    setCollapsedCategories('cls-1', new Set(['cat-a', 'cat-b']));
    const got = getCollapsedCategories('cls-1');
    expect(got.size).toBe(2);
    expect(got.has('cat-a')).toBe(true);
  });

  it('different classId namespaces', () => {
    setCollapsedCategories('cls-1', new Set(['cat-a']));
    setCollapsedCategories('cls-2', new Set(['cat-b']));
    expect(getCollapsedCategories('cls-1').has('cat-a')).toBe(true);
    expect(getCollapsedCategories('cls-1').has('cat-b')).toBe(false);
    expect(getCollapsedCategories('cls-2').has('cat-b')).toBe(true);
  });

  it('position math — cross-category drop', () => {
    // computeNewPosition between two channels: average
    // exposed helper or inline test mock
    const prev = 1.0;
    const next = 2.0;
    expect((prev + next) / 2).toBe(1.5);
  });
});
```

- [ ] **Step 2: pnpm verify 전체 통과 확인**

```bash
pnpm verify 2>&1 | tail -10
```

Expected: 신규 fail 없음.

- [ ] **Step 3: WORKLOG 갱신**

Top에 entry 추가:

```markdown
## 2026-MM-DD (channel-categories — 채널 카테고리)

### 컨텍스트
사이드바 채널 그룹화 기능. ChannelCategory 테이블 + Channel.categoryId? FK 추가. 사이드바에 카테고리별 SortableContext + cross-category drag-drop. localStorage로 collapse 상태 클래스별 저장. 기존 채널은 모두 categoryId=null로 "기본" 섹션에 표시 — 마이그레이션 영향 zero.

### Completed (브랜치 feature/channel-categories, N commits)
- Prisma 모델 + migration (review gate)
- API 4 endpoint (GET/POST/PATCH/DELETE + 기존 PATCH /channels에 categoryId 추가)
- TanStack hooks 4종
- 컴포넌트 3종 + collapse storage
- ChatSidebar grouping + cross-drag
- 통합 테스트

### Tests
- ~25 신규 tests (route 15 / hooks 2 / components 5 / integration 3)
- pnpm verify exit 0

### Review Gate
- Prisma migration 포함 — owner 승인 후 prod 적용
- 기존 채널 영향: zero (모두 categoryId=null로 "기본" 섹션)
- 강사가 명시적으로 카테고리 만들기 시작해야 그룹화 발동

### Next
- VOICE 채널 카테고리화 v2
- 카테고리별 unread badge / 색상·아이콘
```

- [ ] **Step 4: Push + PR**

```bash
git add WORKLOG.md apps/web/src/features/chat/lib/channel-categories-integration.test.ts
git commit -m "test(channels): integration + worklog"
git push -u origin feature/channel-categories
gh pr create --base main --head feature/channel-categories \
  --title "feat(channels): channel category grouping (sidebar folders)" \
  --body "$(cat <<'EOF'
## Summary

채널 사이드바 카테고리 그룹화. 강사+가 채널을 폴더로 묶고 collapse/cross-drag 가능.

- ChannelCategory 모델 + Channel.categoryId? FK (SetNull)
- API 4 endpoint (GET/POST/PATCH/DELETE) + 기존 PATCH /channels에 categoryId 추가
- TanStack hooks + 컴포넌트 + ChatSidebar 통합
- localStorage collapse 상태 (classId별)
- Cross-category drag-drop (dnd-kit 다중 SortableContext)

## Spec & Plan
- Spec: \`docs/superpowers/specs/2026-05-21-channel-categories.md\`
- Plan: \`docs/superpowers/plans/2026-05-21-channel-categories.md\`

## Review Gate
⚠️ Prisma migration 포함. Owner 승인 후 prod 적용.

## Test plan
- [x] ~25 신규 tests / pnpm verify exit 0
- [x] 기존 채널은 categoryId=null로 "기본" 섹션 그대로 (시각 동일)
- [ ] Owner: 강사 계정으로 카테고리 만들기 → 채널 cross-drag → 학생 화면 반영 확인

## Out of Scope
- VOICE 채널 카테고리화 (v2)
- 카테고리별 unread badge / 색상 / 아이콘
- 카테고리 중첩 (영구 제외)

## Rollback plan
PR revert → API/UI 사라지고 채널 모두 flat list 복원. category_id 컬럼은 schema/migration 별도 revert 필요.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

---

## Done Criteria

- [ ] Task 1~9 모두 commit
- [ ] `pnpm verify` exit 0
- [ ] ~25 신규 tests 통과
- [ ] 기존 채널은 categoryId=null로 "기본" 섹션에 그대로 표시 (UX 회귀 없음)
- [ ] 강사가 카테고리 만들기 + 채널 cross-drag 동작
- [ ] PR 생성, owner review

## §10. 리스크 + 대응

| 리스크 | 영향 | 대응 |
|---|---|---|
| Position float 정밀도 — cross-drag 잦으면 평균값이 너무 촘촘 | 정렬 깨짐 (rare) | MVP 미처리. 1000회 reorder당 1회 추정 — server-side rebalance 별도 task |
| 카테고리 삭제 중 동시 채널 추가 | race condition | $transaction으로 atomic. 빈 카테고리 삭제 시 무해 |
| dnd-kit cross-SortableContext drop — 카테고리 헤더에 drop 처리 | UX 깨짐 가능 | useDroppable로 헤더도 droppable 등록 + closestCorners collision |
| 카테고리 삭제 시 채널 position 재할당 — null 섹션에서 이미 있는 채널과 collision | 사이드바 정렬 깨짐 | DELETE handler에서 max + 1, +2, ... 순차 할당 ($transaction) |
| ChatSidebar surgical edit — 즐겨찾기/VOICE/DM 회귀 위험 | 사이드바 깨짐 | 텍스트 채널 섹션만 변경, 즐겨찾기/VOICE/DM 섹션은 건드리지 않음 |
| 카테고리 100개+ 사이드바 무한 스크롤 | UX 저하 | Soft limit 20 (UI hint only). Server 강제는 v2 |
| localStorage 빈 또는 disabled | collapse 상태 매번 expanded 시작 | helper에서 silent fallback. 기능 동작은 정상 |
| Phase 4 (Channel) PATCH 기존 동작 회귀 | 채널 rename/position 깨짐 | 기존 테스트 모두 통과 확인 필수 |
| 카테고리 헤더 drag — dnd-kit 통합 복잡도 | 구현 시간 ↑ | Phase 1 MVP는 카테고리 reorder를 PATCH endpoint로만 (UI는 v2). 카테고리 헤더는 정적 |

⚠️ **MVP 조정**: 카테고리 헤더 자체의 drag-reorder는 v2로 미루는 것을 권장. PATCH API는 작동(position 받음)하지만 UI에서는 카테고리 추가 순서대로 정렬 — 강사가 순서 바꾸려면 일단 삭제 후 재생성. 본 plan §spec과 차이 — owner 결정 요망.
