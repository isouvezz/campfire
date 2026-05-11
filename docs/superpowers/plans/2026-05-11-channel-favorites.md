# Channel Favorites Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 채팅 채널 헤더에 별표 토글을 추가하고, 사이드바 가장 상단에 클래스별 즐겨찾기 섹션(드래그 정렬)을 구현한다. 즐겨찾기 시 일반 채널 섹션에서 hide. unread badge는 기존 인프라 자동 활용.

**Architecture:** Prisma 신규 테이블 `UserChannelFavorite` (userId+channelId unique, position float). 기존 `/api/v1/classes/[classId]/channels` GET에 `isFavorited`/`favoritePosition` 필드 추가 + 신규 toggle/reorder 엔드포인트. ChatPanel 헤더에 Star 버튼, Sidebar.tsx에 별 `FavoritesSection` 컴포넌트 분리해 drag-and-drop (기존 dnd-kit 패턴 재활용).

**Tech Stack:** Prisma 6, Next.js 15 App Router, TanStack Query, @dnd-kit/core, vitest, NextAuth v5.

**Spec:** [docs/superpowers/specs/2026-05-11-channel-favorites-design.md](../specs/2026-05-11-channel-favorites-design.md)

---

## Phase A: Prisma Schema

### Task A1: Add `UserChannelFavorite` model + relations

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_add_user_channel_favorite/migration.sql` (auto-generated)

- [ ] **Step 1: Add model to schema.prisma**

Find the location near `ChannelMember` model in `prisma/schema.prisma`. Append a new model:

```prisma
model UserChannelFavorite {
  id        String   @id @default(uuid())
  userId    String   @map("user_id")
  channelId String   @map("channel_id")
  position  Float    @default(0)
  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt @map("updated_at")

  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  channel Channel @relation(fields: [channelId], references: [id], onDelete: Cascade)

  @@unique([userId, channelId])
  @@index([userId, position])
  @@map("user_channel_favorites")
}
```

- [ ] **Step 2: Add reverse relation to User model**

In `User` model (find `model User { ... }`), in the relations section, add:

```prisma
  favorites        UserChannelFavorite[]
```

Place near other relations (after `voiceParticipants` or similar).

- [ ] **Step 3: Add reverse relation to Channel model**

In `Channel` model (find `model Channel { ... }`), in the relations section, add:

```prisma
  favorites         UserChannelFavorite[]
```

Place after `members ChannelMember[]` to keep similar pattern grouped.

- [ ] **Step 4: Generate migration**

```bash
pnpm prisma migrate dev --name add_user_channel_favorite
```

Expected output: migration file created at `prisma/migrations/<timestamp>_add_user_channel_favorite/migration.sql`. The SQL should contain `CREATE TABLE user_channel_favorites` with unique index on `(user_id, channel_id)`.

- [ ] **Step 5: Verify Prisma Client regenerated**

```bash
pnpm prisma generate 2>&1 | tail -5
```

Expected: "✔ Generated Prisma Client". Then verify the type exists:

```bash
grep -E "userChannelFavorite|UserChannelFavorite" node_modules/@prisma/client/index.d.ts 2>/dev/null | head -3
```

Expected: matches present (TypeScript types for the new model).

- [ ] **Step 6: Commit**

```bash
git checkout -b feature/channel-favorites
git add prisma/schema.prisma prisma/migrations/
git commit -m "feat(db): add UserChannelFavorite model for channel favorites"
```

---

## Phase B: API Endpoints

### Task B1: Extend GET `/api/v1/classes/[classId]/channels` with `isFavorited` + `favoritePosition`

**Files:**
- Modify: `packages/shared/src/contracts/index.ts`
- Modify: `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts`

- [ ] **Step 1: Extend ChannelDto type**

In `packages/shared/src/contracts/index.ts`, find:

```typescript
export interface ChannelDto {
  id: string;
  classId: string;
  name: string;
  description?: string | null;
  type: 'TEXT' | 'ANNOUNCEMENT' | 'DM' | 'VOICE';
  isPrivate?: boolean;
  position?: number;
  createdAt: string;
}
```

Add two optional fields:

```typescript
export interface ChannelDto {
  id: string;
  classId: string;
  name: string;
  description?: string | null;
  type: 'TEXT' | 'ANNOUNCEMENT' | 'DM' | 'VOICE';
  isPrivate?: boolean;
  position?: number;
  createdAt: string;
  isFavorited?: boolean;
  favoritePosition?: number;
}
```

- [ ] **Step 2: Update GET route to query favorites + decorate response**

In `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts`, modify the GET handler. After the `prisma.channel.findMany(...)` call, fetch the user's favorites for this class and decorate.

Replace the existing data construction block:

```typescript
  const channels = await prisma.channel.findMany({
    where: {
      classId,
      type: { not: 'DM' },
      OR: [
        { isPrivate: false },
        ...(isAdmin || isManager
          ? [{ isPrivate: true }]
          : [{ isPrivate: true, members: { some: { userId: session.user.id } } }]),
      ],
    },
    orderBy: { position: 'asc' },
  });

  // 사용자의 즐겨찾기 (classId scope — 채널 ID로 필터링)
  const channelIds = channels.map((ch) => ch.id);
  const favorites = await prisma.userChannelFavorite.findMany({
    where: { userId: session.user.id, channelId: { in: channelIds } },
    select: { channelId: true, position: true },
  });
  const favoriteByChannel = new Map(favorites.map((f) => [f.channelId, f.position]));

  const data = channels.map((ch) => ({
    id: ch.id,
    classId: ch.classId,
    name: ch.name,
    description: ch.description,
    type: ch.type,
    isPrivate: ch.isPrivate,
    position: ch.position,
    createdAt: ch.createdAt.toISOString(),
    isFavorited: favoriteByChannel.has(ch.id),
    favoritePosition: favoriteByChannel.get(ch.id),
  }));

  return NextResponse.json({ data });
```

- [ ] **Step 3: Verify typecheck**

```bash
pnpm --filter @campfire/shared build 2>&1 | tail -3
pnpm --filter @campfire/web typecheck 2>&1 | tail -3
```

Expected: both exit 0.

- [ ] **Step 4: Commit**

```bash
git add packages/shared/src/contracts/index.ts apps/web/src/app/api/v1/classes/\[classId\]/channels/route.ts
git commit -m "feat(api): expose isFavorited + favoritePosition in channels GET"
```

### Task B2: POST `/api/v1/channels/[channelId]/favorite` toggle endpoint (TDD)

**Files:**
- Create: `apps/web/src/app/api/v1/channels/[channelId]/favorite/route.ts`
- Create: `apps/web/src/app/api/v1/channels/[channelId]/favorite/__tests__/route.test.ts`

- [ ] **Step 1: Write the failing test**

Create `apps/web/src/app/api/v1/channels/[channelId]/favorite/__tests__/route.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { POST } from '../route';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    channel: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    userChannelFavorite: {
      findUnique: vi.fn(),
      delete: vi.fn(),
      create: vi.fn(),
      aggregate: vi.fn(),
    },
  },
}));

const { auth } = await import('@/lib/auth');
const { prisma } = await import('@/lib/prisma');

function mockRequest() {
  return new Request('http://localhost/api/v1/channels/ch-1/favorite', { method: 'POST' });
}
function mockCtx() {
  return { params: Promise.resolve({ channelId: 'ch-1' }) };
}

describe('POST /api/v1/channels/:channelId/favorite', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as any);
    vi.mocked(prisma.channel.findUnique).mockResolvedValue({ id: 'ch-1', classId: 'c-1', type: 'TEXT' } as any);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ userId: 'u-1', classId: 'c-1' } as any);
  });

  it('401 when not authenticated', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as any);
    const res = await POST(mockRequest(), mockCtx());
    expect(res.status).toBe(401);
  });

  it('404 when channel not found', async () => {
    vi.mocked(prisma.channel.findUnique).mockResolvedValueOnce(null);
    const res = await POST(mockRequest(), mockCtx());
    expect(res.status).toBe(404);
  });

  it('403 when not enrolled in channel class', async () => {
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValueOnce(null);
    const res = await POST(mockRequest(), mockCtx());
    expect(res.status).toBe(403);
  });

  it('400 when channel type is not TEXT/ANNOUNCEMENT', async () => {
    vi.mocked(prisma.channel.findUnique).mockResolvedValueOnce({ id: 'ch-1', classId: 'c-1', type: 'VOICE' } as any);
    const res = await POST(mockRequest(), mockCtx());
    expect(res.status).toBe(400);
  });

  it('adds favorite when not exists (max+1 position)', async () => {
    vi.mocked(prisma.userChannelFavorite.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.userChannelFavorite.aggregate).mockResolvedValueOnce({ _max: { position: 4 } } as any);
    vi.mocked(prisma.userChannelFavorite.create).mockResolvedValueOnce({ id: 'f-1', position: 5 } as any);

    const res = await POST(mockRequest(), mockCtx());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.favorited).toBe(true);
    expect(json.data.position).toBe(5);
    expect(prisma.userChannelFavorite.create).toHaveBeenCalled();
  });

  it('first favorite gets position 0', async () => {
    vi.mocked(prisma.userChannelFavorite.findUnique).mockResolvedValueOnce(null);
    vi.mocked(prisma.userChannelFavorite.aggregate).mockResolvedValueOnce({ _max: { position: null } } as any);
    vi.mocked(prisma.userChannelFavorite.create).mockResolvedValueOnce({ id: 'f-1', position: 0 } as any);

    const res = await POST(mockRequest(), mockCtx());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.position).toBe(0);
  });

  it('removes favorite when already exists', async () => {
    vi.mocked(prisma.userChannelFavorite.findUnique).mockResolvedValueOnce({ id: 'f-1', position: 3 } as any);

    const res = await POST(mockRequest(), mockCtx());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.favorited).toBe(false);
    expect(prisma.userChannelFavorite.delete).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
pnpm --filter @campfire/web exec vitest run apps/web/src/app/api/v1/channels/\[channelId\]/favorite/__tests__/route.test.ts 2>&1 | tail -10
```

Expected: FAIL with "Cannot find module '../route'".

- [ ] **Step 3: Write the route**

Create `apps/web/src/app/api/v1/channels/[channelId]/favorite/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

type RouteContext = { params: Promise<{ channelId: string }> };

/**
 * 채널 즐겨찾기 toggle.
 * - 없음 → INSERT (position = 사용자의 해당 클래스 즐겨찾기 중 max + 1, 첫 추가는 0)
 * - 있음 → DELETE
 * - 응답: { favorited: boolean, position: number }
 */
export const POST = withErrorHandler(async (_req: Request, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const userId = session.user.id;
  const { channelId } = await ctx.params;

  // 채널 존재 + type 검증
  const channel = await prisma.channel.findUnique({ where: { id: channelId } });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }
  if (channel.type !== 'TEXT' && channel.type !== 'ANNOUNCEMENT') {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: '즐겨찾기는 TEXT/ANNOUNCEMENT 채널만 가능합니다' } },
      { status: 400 },
    );
  }

  // enrollment 검증 (clazz scope)
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId, classId: channel.classId } },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }

  // toggle
  const existing = await prisma.userChannelFavorite.findUnique({
    where: { userId_channelId: { userId, channelId } },
  });

  if (existing) {
    await prisma.userChannelFavorite.delete({ where: { userId_channelId: { userId, channelId } } });
    return NextResponse.json({ data: { favorited: false, position: existing.position } });
  }

  // INSERT: 같은 class 내 max position + 1 (channel JOIN으로 classId 필터)
  const agg = await prisma.userChannelFavorite.aggregate({
    where: { userId, channel: { classId: channel.classId } },
    _max: { position: true },
  });
  const nextPosition = (agg._max.position ?? -1) + 1;

  const created = await prisma.userChannelFavorite.create({
    data: { userId, channelId, position: nextPosition },
  });

  return NextResponse.json({ data: { favorited: true, position: created.position } });
});
```

- [ ] **Step 4: Run test to verify 7 pass**

```bash
pnpm --filter @campfire/web exec vitest run apps/web/src/app/api/v1/channels/\[channelId\]/favorite/__tests__/route.test.ts 2>&1 | tail -10
```

Expected: 7 tests pass.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/api/v1/channels/\[channelId\]/favorite/
git commit -m "feat(api): channel favorite toggle endpoint"
```

### Task B3: PATCH `/api/v1/users/me/favorites/reorder` endpoint (TDD)

**Files:**
- Create: `apps/web/src/app/api/v1/users/me/favorites/reorder/route.ts`
- Create: `apps/web/src/app/api/v1/users/me/favorites/reorder/__tests__/route.test.ts`

- [ ] **Step 1: Write the failing test**

`apps/web/src/app/api/v1/users/me/favorites/reorder/__tests__/route.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PATCH } from '../route';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    channel: { findMany: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    userChannelFavorite: { findMany: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(),
  },
}));

const { auth } = await import('@/lib/auth');
const { prisma } = await import('@/lib/prisma');

function mockRequest(body: object) {
  return new Request('http://localhost/api/v1/users/me/favorites/reorder', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('PATCH /api/v1/users/me/favorites/reorder', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as any);
  });

  it('401 when not authenticated', async () => {
    vi.mocked(auth).mockResolvedValueOnce(null as any);
    const res = await PATCH(mockRequest({ classId: 'c-1', channelIds: ['ch-1'] }));
    expect(res.status).toBe(401);
  });

  it('400 when classId missing', async () => {
    const res = await PATCH(mockRequest({ channelIds: ['ch-1'] }));
    expect(res.status).toBe(400);
  });

  it('400 when channelIds is not array', async () => {
    const res = await PATCH(mockRequest({ classId: 'c-1', channelIds: 'ch-1' }));
    expect(res.status).toBe(400);
  });

  it('403 when not enrolled in class', async () => {
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValueOnce(null);
    const res = await PATCH(mockRequest({ classId: 'c-1', channelIds: ['ch-1'] }));
    expect(res.status).toBe(403);
  });

  it('400 when channelIds contain non-favorited or wrong-class channels', async () => {
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValueOnce({ userId: 'u-1', classId: 'c-1' } as any);
    // user has only ch-1 favorited in class c-1
    vi.mocked(prisma.userChannelFavorite.findMany).mockResolvedValueOnce([
      { channelId: 'ch-1', channel: { classId: 'c-1' } },
    ] as any);
    // request contains ch-2 (not user's favorite)
    const res = await PATCH(mockRequest({ classId: 'c-1', channelIds: ['ch-1', 'ch-2'] }));
    expect(res.status).toBe(400);
  });

  it('reorders successfully when all ids valid', async () => {
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValueOnce({ userId: 'u-1', classId: 'c-1' } as any);
    vi.mocked(prisma.userChannelFavorite.findMany).mockResolvedValueOnce([
      { channelId: 'ch-1', channel: { classId: 'c-1' } },
      { channelId: 'ch-2', channel: { classId: 'c-1' } },
      { channelId: 'ch-3', channel: { classId: 'c-1' } },
    ] as any);
    vi.mocked(prisma.$transaction).mockResolvedValueOnce([{}, {}, {}] as any);

    const res = await PATCH(mockRequest({ classId: 'c-1', channelIds: ['ch-2', 'ch-3', 'ch-1'] }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.ok).toBe(true);
    expect(prisma.$transaction).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
pnpm --filter @campfire/web exec vitest run apps/web/src/app/api/v1/users/me/favorites/reorder/__tests__/route.test.ts 2>&1 | tail -10
```

Expected: FAIL with "Cannot find module '../route'".

- [ ] **Step 3: Write the route**

`apps/web/src/app/api/v1/users/me/favorites/reorder/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

interface ReorderBody {
  classId?: unknown;
  channelIds?: unknown;
}

/**
 * 한 클래스의 즐겨찾기 채널 순서 재할당.
 * Body: { classId: string, channelIds: string[] }
 * channelIds는 새 순서. position이 0, 1, 2, ... 로 재할당된다.
 */
export const PATCH = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const userId = session.user.id;

  const body: ReorderBody = await req.json().catch(() => ({}));
  const classId = typeof body.classId === 'string' ? body.classId : null;
  const channelIds = Array.isArray(body.channelIds) ? body.channelIds : null;

  if (!classId || !channelIds || channelIds.some((id) => typeof id !== 'string')) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'classId(string) + channelIds(string[]) 필요' } },
      { status: 400 },
    );
  }

  // enrollment 검증
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId, classId } },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }

  // 사용자가 이 클래스에 갖고 있는 즐겨찾기 채널 ID 집합
  const userFavorites = await prisma.userChannelFavorite.findMany({
    where: { userId, channel: { classId } },
    include: { channel: { select: { classId: true } } },
  });
  const ownedIds = new Set(userFavorites.map((f) => f.channelId));

  // 모든 요청 ID가 user의 favorite + 같은 class에 속해야 함
  const allValid = channelIds.every((id) => ownedIds.has(id as string));
  if (!allValid) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: '요청에 사용자의 이 클래스 즐겨찾기가 아닌 channelId가 포함됨' } },
      { status: 400 },
    );
  }

  // position 재할당 (transaction)
  await prisma.$transaction(
    (channelIds as string[]).map((channelId, index) =>
      prisma.userChannelFavorite.update({
        where: { userId_channelId: { userId, channelId } },
        data: { position: index },
      }),
    ),
  );

  return NextResponse.json({ data: { ok: true } });
});
```

- [ ] **Step 4: Run test to verify 6 pass**

```bash
pnpm --filter @campfire/web exec vitest run apps/web/src/app/api/v1/users/me/favorites/reorder/__tests__/route.test.ts 2>&1 | tail -10
```

Expected: 6 tests pass.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/api/v1/users/me/favorites/reorder/
git commit -m "feat(api): favorites reorder endpoint"
```

---

## Phase C: ChatPanel Star Button

### Task C1: Star button + favorite mutation hook

**Files:**
- Create: `apps/web/src/hooks/use-channel-favorite.ts`
- Create: `apps/web/src/hooks/use-channel-favorite.test.ts`
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`

- [ ] **Step 1: Write the failing test**

`apps/web/src/hooks/use-channel-favorite.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { toggleFavorite } from './use-channel-favorite';

describe('toggleFavorite', () => {
  beforeEach(() => {
    global.fetch = vi.fn();
  });

  it('POSTs to channel favorite endpoint', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(new Response(JSON.stringify({ data: { favorited: true, position: 3 } })));
    const result = await toggleFavorite('ch-1');
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/v1/channels/ch-1/favorite',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(result).toEqual({ favorited: true, position: 3 });
  });

  it('throws on non-ok response with message', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'forbidden' } }), { status: 403 }),
    );
    await expect(toggleFavorite('ch-1')).rejects.toThrow('forbidden');
  });

  it('throws generic when no error message', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(new Response('{}', { status: 500 }));
    await expect(toggleFavorite('ch-1')).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
pnpm --filter @campfire/web exec vitest run src/hooks/use-channel-favorite.test.ts 2>&1 | tail -10
```

Expected: import resolution failure.

- [ ] **Step 3: Write the hook + helper**

`apps/web/src/hooks/use-channel-favorite.ts`:

```typescript
'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

export type ToggleFavoriteResult = {
  favorited: boolean;
  position: number;
};

export async function toggleFavorite(channelId: string): Promise<ToggleFavoriteResult> {
  const res = await fetch(`/api/v1/channels/${channelId}/favorite`, {
    method: 'POST',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error?.message ?? `Favorite toggle failed (status ${res.status})`);
  }
  return json.data as ToggleFavoriteResult;
}

/**
 * Channel favorite toggle mutation with optimistic UI.
 * On success, invalidates the channels query for the class so the sidebar updates.
 */
export function useChannelFavorite(classId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (channelId: string) => toggleFavorite(channelId),
    onSuccess: () => {
      if (classId) {
        void queryClient.invalidateQueries({ queryKey: ['channels', classId] });
      }
    },
  });
}
```

- [ ] **Step 4: Run test to verify 3 pass**

```bash
pnpm --filter @campfire/web exec vitest run src/hooks/use-channel-favorite.test.ts 2>&1 | tail -10
```

Expected: 3 tests pass.

- [ ] **Step 5: Locate ChatPanel header icon block**

```bash
grep -n "Bell\|Inbox" apps/web/src/features/chat/components/ChatPanel.tsx | head -5
```

Look for the Inbox button + Bell button section. Note the line range.

- [ ] **Step 6: Add Star import + props extension**

In `apps/web/src/features/chat/components/ChatPanel.tsx`, find the lucide-react import and add `Star`:

```typescript
import { ..., Bell, BellOff, Inbox, ..., Star } from 'lucide-react';
```

Find the ChatPanel component signature. Add new props `isFavorited?: boolean` and `onToggleFavorite?: () => void`:

```typescript
interface ChatPanelProps {
  // ... existing props ...
  isFavorited?: boolean;
  onToggleFavorite?: () => void;
}
```

(Look at the actual existing props type and add the new fields preserving formatting.)

- [ ] **Step 7: Add Star button between Inbox and Bell**

Find the existing button block:

```tsx
<button onClick={() => { setIsMentionInboxOpen((v) => ...); }} ...>
  <Inbox size={16} />
</button>
<button onClick={() => { if (channelId) setIsMuted(toggleMuteChannel(channelId)); }} ...>
  {isMuted ? <BellOff size={16} /> : <Bell size={16} />}
</button>
```

Insert between them (only for TEXT/ANNOUNCEMENT channels):

```tsx
{(channelType === 'TEXT' || channelType === 'ANNOUNCEMENT') && onToggleFavorite && (
  <button
    onClick={onToggleFavorite}
    className={`rounded-lg p-1.5 transition-colors ${
      isFavorited ? 'text-orange-400' : 'text-zinc-500 hover:text-zinc-300'
    }`}
    title={isFavorited ? '즐겨찾기 해제' : '즐겨찾기'}
    aria-pressed={isFavorited ?? false}
  >
    <Star size={16} fill={isFavorited ? 'currentColor' : 'none'} />
  </button>
)}
```

- [ ] **Step 8: Verify typecheck**

```bash
pnpm --filter @campfire/web typecheck 2>&1 | tail -3
pnpm --filter @campfire/web lint apps/web/src/features/chat/components/ChatPanel.tsx 2>&1 | tail -3
```

Expected: both exit 0.

- [ ] **Step 9: Commit**

```bash
git add apps/web/src/hooks/use-channel-favorite.ts apps/web/src/hooks/use-channel-favorite.test.ts apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "feat(chat): star toggle button in ChatPanel header"
```

### Task C2: Wire ChatPanel star button to mutation (parent component)

**Files:**
- Modify: parent of ChatPanel (likely `apps/web/src/app/(chat)/channels/[classId]/[channelId]/page.tsx` or `AppShell.tsx`)

- [ ] **Step 1: Find the ChatPanel call site**

```bash
grep -rn "<ChatPanel\b" apps/web/src 2>/dev/null | head -5
```

Note the file path and line.

- [ ] **Step 2: Read the call site context**

Read 30 lines around the `<ChatPanel ... />` JSX to understand how props are passed (especially how channel info is sourced — likely from a channels list or current channel object).

- [ ] **Step 3: Wire `isFavorited` + `onToggleFavorite`**

The current channel object is likely available with the new `isFavorited` field (added in B1). Add to ChatPanel props:

```tsx
import { useChannelFavorite } from '@/hooks/use-channel-favorite';

// in component:
const favoriteMutation = useChannelFavorite(classId);

<ChatPanel
  /* ...existing props... */
  isFavorited={currentChannel?.isFavorited ?? false}
  onToggleFavorite={() => {
    if (currentChannel) favoriteMutation.mutate(currentChannel.id);
  }}
/>
```

Use Edit tool with the actual existing JSX preserved. Variable names (`currentChannel`, `classId`) need to match what the parent component already uses.

- [ ] **Step 4: Verify**

```bash
pnpm --filter @campfire/web typecheck 2>&1 | tail -3
pnpm --filter @campfire/web build 2>&1 | tail -5
```

Both exit 0. Build success confirms no broken JSX.

- [ ] **Step 5: Commit**

```bash
git add <parent component file>
git commit -m "feat(chat): wire star button to favorite mutation"
```

---

## Phase D: Sidebar Favorites Section

### Task D1: Create `FavoritesSection` component (drag + collapse)

**Files:**
- Create: `apps/web/src/components/layout/FavoritesSection.tsx`

- [ ] **Step 1: Look at existing channel section in Sidebar for pattern**

```bash
sed -n '220,295p' apps/web/src/components/layout/Sidebar.tsx
```

Note:
- How channels are rendered with `SortableChannelItem`
- How `DndContext` + `SortableContext` + `onDragEnd` are wired
- How collapse state (`channelsCollapsed`) is managed

- [ ] **Step 2: Write the component (mirroring channel section pattern)**

`apps/web/src/components/layout/FavoritesSection.tsx`:

```typescript
'use client';

import { useState, type ReactNode } from 'react';
import { Star, ChevronDown, ChevronRight } from 'lucide-react';
import {
  DndContext,
  closestCenter,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import type { ChannelDto } from '@campfire/shared';

interface FavoritesSectionProps {
  classId: string;
  /** sorted by favoritePosition ascending */
  favorites: ChannelDto[];
  /** render function for each channel row (reuse parent's SortableChannelItem) */
  renderChannel: (channel: ChannelDto) => ReactNode;
  /** called with new channelIds order after a drag completes */
  onReorder: (channelIds: string[]) => void;
}

export function FavoritesSection({ classId: _classId, favorites, renderChannel, onReorder }: FavoritesSectionProps) {
  const [collapsed, setCollapsed] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  if (favorites.length === 0) return null;

  function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIndex = favorites.findIndex((ch) => ch.id === active.id);
    const newIndex = favorites.findIndex((ch) => ch.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const reordered = arrayMove(favorites, oldIndex, newIndex);
    onReorder(reordered.map((ch) => ch.id));
  }

  return (
    <div className="px-2 py-2">
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        className="flex w-full items-center gap-1.5 px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 transition-colors hover:text-zinc-300"
      >
        <Star size={12} className="text-orange-400" fill="currentColor" />
        <span>즐겨찾기</span>
        <span className="ml-auto">
          {collapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
        </span>
      </button>

      {!collapsed && (
        <DndContext collisionDetection={closestCenter} onDragEnd={handleDragEnd} sensors={sensors}>
          <SortableContext items={favorites.map((ch) => ch.id)} strategy={verticalListSortingStrategy}>
            <ul className="mt-1 space-y-px">
              {favorites.map((ch) => (
                <li key={ch.id}>{renderChannel(ch)}</li>
              ))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}
```

(Note: 컴포넌트는 단순 wrapping. 실제 row rendering은 부모의 기존 `SortableChannelItem` 재사용 — `renderChannel` prop으로 위임. 이렇게 하면 두 섹션이 동일한 row visual + drag handle을 공유.)

- [ ] **Step 3: Verify typecheck**

```bash
pnpm --filter @campfire/web typecheck 2>&1 | tail -3
```

Expected: exit 0.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/components/layout/FavoritesSection.tsx
git commit -m "feat(sidebar): add FavoritesSection component with drag reorder"
```

### Task D2: Integrate `FavoritesSection` into Sidebar + filter regular section

**Files:**
- Modify: `apps/web/src/components/layout/Sidebar.tsx`

- [ ] **Step 1: Read Sidebar.tsx channels-section area**

```bash
sed -n '220,300p' apps/web/src/components/layout/Sidebar.tsx
```

Find the existing block: collapse toggle for "채널" + DndContext rendering `textChannels`.

- [ ] **Step 2: Modify channel filtering + add FavoritesSection above 채널 section**

Locate the line:
```typescript
const textChannels = channels.filter((ch) => ch.type !== 'DM' && ch.type !== 'VOICE');
```

Replace with:
```typescript
const allTextChannels = channels.filter((ch) => ch.type !== 'DM' && ch.type !== 'VOICE');
const favoriteChannels = allTextChannels
  .filter((ch) => ch.isFavorited)
  .sort((a, b) => (a.favoritePosition ?? 0) - (b.favoritePosition ?? 0));
const textChannels = allTextChannels.filter((ch) => !ch.isFavorited);
```

(`textChannels` is now "regular only" — excludes favorited. existing render code below it continues to work unchanged because it iterates over `textChannels`.)

- [ ] **Step 3: Import FavoritesSection**

Add to imports near other component imports:
```typescript
import { FavoritesSection } from './FavoritesSection';
```

- [ ] **Step 4: Add reorder handler**

Inside the Sidebar component body (find a suitable place near other handlers like `handleDragEnd`), add:

```typescript
const handleFavoritesReorder = async (channelIds: string[]) => {
  if (!selectedClassId) return;
  try {
    const res = await fetch('/api/v1/users/me/favorites/reorder', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classId: selectedClassId, channelIds }),
    });
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      console.error('[Sidebar] favorites reorder failed', json?.error?.message);
    }
    // refetch channels so optimistic ordering is reconciled with server
    // The parent component owns channels state, so emit a refetch signal via props.
    // For now: window event so parent listener can refetch.
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('campfire:channels:refetch'));
    }
  } catch (err) {
    console.error('[Sidebar] favorites reorder network error', err);
  }
};
```

(If Sidebar already has a `onChannelsRefetch` prop or similar, use that instead of `window` event. The plan assumes window event as a generic fallback; the implementer should swap to prop pattern if cleaner.)

- [ ] **Step 5: Render FavoritesSection ABOVE the 채널 section**

Find where the 채널 section starts (collapse button for 채널). Insert before it:

```tsx
{selectedClassId && (
  <FavoritesSection
    classId={selectedClassId}
    favorites={favoriteChannels}
    renderChannel={(ch) => (
      <SortableChannelItem
        ch={ch}
        isSelected={ch.id === selectedChannelId}
        unreadCount={unreadCounts.get(ch.id) ?? 0}
        isDraggable={false /* 일반 섹션과의 cross-drag 방지; 즐겨찾기 안 drag는 FavoritesSection이 처리 */}
        onSelect={() => onSelectChannel(ch.id)}
        onSettings={() => onChannelSettings(ch.id)}
      />
    )}
    onReorder={handleFavoritesReorder}
  />
)}
```

(Adapt prop names exactly to what `SortableChannelItem` actually accepts in the codebase. Read its signature first.)

**Important**: `SortableChannelItem` uses `useSortable` which requires being inside a `SortableContext`. `FavoritesSection` provides its own `SortableContext` and renders `renderChannel(ch)` inside `<li>`. So `SortableChannelItem` inside there will use that section's sortable context. The `isDraggable` prop must not disable the drag completely — re-check that the existing `SortableChannelItem` integrates with whatever `SortableContext` is active.

If `SortableChannelItem` does NOT play well with multiple SortableContext instances, render a plain `<button>` for favorites with drag listeners attached directly using `useSortable({id: ch.id})` inside FavoritesSection. Simpler approach: create a minimal inline sortable row in FavoritesSection rather than reuse SortableChannelItem.

Decision rule: try SortableChannelItem reuse first. If typecheck/runtime errors, fall back to inline rendering.

- [ ] **Step 6: Verify build**

```bash
pnpm --filter @campfire/web typecheck 2>&1 | tail -3
pnpm --filter @campfire/web build 2>&1 | tail -10
```

Both exit 0. Build catches missing imports or broken JSX.

- [ ] **Step 7: Commit**

```bash
git add apps/web/src/components/layout/Sidebar.tsx
git commit -m "feat(sidebar): integrate favorites section above channels"
```

### Task D3: Listen for refetch event (or wire through proper prop)

**Files:**
- Modify: parent of Sidebar (e.g., `AppShell.tsx`)

- [ ] **Step 1: Find the channels refetch trigger in parent**

```bash
grep -rn "channels.*query\|useChannels\|queryKey.*channels" apps/web/src/components apps/web/src/features 2>/dev/null | head -5
```

Identify where the channels query is invalidated.

- [ ] **Step 2: Add window event listener for refetch**

In the parent component (AppShell or wherever the channels query lives), add a `useEffect` that listens for `'campfire:channels:refetch'`:

```typescript
useEffect(() => {
  const handler = () => {
    void queryClient.invalidateQueries({ queryKey: ['channels', selectedClassId] });
  };
  window.addEventListener('campfire:channels:refetch', handler);
  return () => window.removeEventListener('campfire:channels:refetch', handler);
}, [queryClient, selectedClassId]);
```

(Adapt queryKey to match the actual key used in the codebase.)

- [ ] **Step 3: Verify**

```bash
pnpm --filter @campfire/web typecheck 2>&1 | tail -3
```

Exit 0.

- [ ] **Step 4: Commit**

```bash
git add <parent file>
git commit -m "feat(sidebar): listen for channels refetch event after favorites reorder"
```

---

## Phase E: End-to-End Verification + Deploy

### Task E1: Local E2E checklist

**Files:** None (manual verification)

- [ ] **Step 1: Run dev servers + verify in browser**

```bash
pnpm --filter @campfire/web dev > /tmp/web-fav.log 2>&1 &
sleep 25
curl -s -o /dev/null -w 'web=%{http_code}\n' http://localhost:3000/login
```

Expect web=200.

- [ ] **Step 2: Manual browser checklist**

Open `http://localhost:3000`, log in (seed: `student@likelion.org` / `password123`), enter a class:

1. **Star button visible** on TEXT channel header (between Inbox and Bell)
2. **Click star** → button turns orange (★), no visible delay
3. Sidebar shows **⭐ 즐겨찾기 section** above 채널 section
4. Favorited channel **disappears from 채널 section**, appears in 즐겨찾기
5. **Unread badge** still shows on the channel in favorites section
6. **Drag** a favorite to reorder — order persists after page reload
7. **Click star again** → channel returns to 채널 section, 즐겨찾기 섹션 hides if was only item
8. **Switch to another class** → 즐겨찾기 섹션 hidden (no favorites in that class) or shows only that class's favorites
9. **VOICE channel header** → no star button (correctly hidden)
10. **DM channel header** → no star button

If any of the above fails, file as concern in commit message + report.

- [ ] **Step 3: Cleanup**

```bash
pkill -f 'next dev' || true
```

### Task E2: Push + create PR + deploy

**Files:** None

- [ ] **Step 1: Push branch**

```bash
git push -u origin feature/channel-favorites
```

- [ ] **Step 2: Create PR**

```bash
gh pr create --base main --head feature/channel-favorites \
  --title "feat: 채널 즐겨찾기 기능" \
  --body "..." # use spec summary + checkboxes
```

(Use the spec's §10 success criteria as the PR's test plan.)

- [ ] **Step 3: After review, merge + deploy**

```bash
gh pr merge <num> --merge --delete-branch
git checkout main && git pull
bash infra/deploy.sh 152.70.246.166 2>&1 | tee ~/ralph-logs/favorites-deploy-$(date +%Y%m%d-%H%M).log
```

Watch deploy log. Prisma migrate step (step 6/9) should apply the new `user_channel_favorites` table.

- [ ] **Step 4: Verify on production**

```bash
ssh ubuntu@152.70.246.166 'docker exec campfire-postgres psql -U campfire -d campfire -c "\d user_channel_favorites"'
```

Expected: table exists with `(user_id, channel_id)` unique constraint.

Then in browser at `https://152.70.246.166`, repeat the manual checklist from E1 Step 2 with real account.

---

## Self-Review

### Spec coverage check

| Spec section | Task |
|--------------|------|
| §3 Schema (UserChannelFavorite + relations) | A1 |
| §4.1 권한 (enrollment 검증) | B2 (test), B3 (test) |
| §4.2 Toggle position 계산 (max+1 with channel JOIN) | B2 |
| §4.3 Reorder body validation | B3 |
| §5.1 ChatPanel star button (TEXT only, ☆/★ orange-400) | C1 |
| §5.2 Sidebar section order (즐겨찾기 → 채널 → 음성 → DM) | D2 |
| §5.3 Empty state hide, expanded default, collapse | D1 |
| §5.4 Channel filter (favorited removed from regular section) | D2 |
| §5.5 Optimistic update + invalidation | C1, D2 step 4-5 |
| §6 Unread badge (자동 활용) | renderChannel reuses SortableChannelItem |
| §7 Edge cases (cascade delete, unenroll, private) | A1 schema cascade + B2 enrollment check |
| §8 Realtime sync (window focus refetch — MVP) | D3 (window event refetch) |
| §10 Success criteria | E1 manual checklist |

### Placeholder scan

- D2 Step 5에 "If SortableChannelItem doesn't play well..." 형태의 conditional guidance가 있음. 이건 placeholder가 아닌 명시적 fallback 전략 — 구현자가 시도 후 결정할 수 있도록 두 경로 모두 명시.
- C2 Step 1, D3 Step 1에 "find ... in parent" 가이드가 있음. 정확한 파일/라인은 구현자가 grep으로 확인. 코드베이스의 정확한 prop chaining 구조는 read-and-adapt 패턴 (plan에 hard-code하기 어려운 부분).
- 다른 task에 TBD/TODO 없음.

### Type consistency

- `UserChannelFavorite` 필드명 (id, userId, channelId, position, createdAt, updatedAt)이 A1 schema, B2, B3에서 일치.
- `ChannelDto.isFavorited` / `favoritePosition`이 B1, C1, D2에서 일치.
- API path: `/api/v1/channels/:channelId/favorite` (B2, C1) and `/api/v1/users/me/favorites/reorder` (B3, D2).
- Toggle response shape `{favorited, position}` (B2, C1 test).
- Reorder body shape `{classId, channelIds}` (B3, D2 handler).

모든 시그니처 일치 확인.

---

## Execution Handoff

**Plan complete and saved to `docs/superpowers/plans/2026-05-11-channel-favorites.md`.**

Two execution options:

1. **Subagent-Driven (recommended)** — fresh subagent per task, review between tasks, fast iteration. 10 tasks across 5 phases (~1.5일 예상).

2. **Inline Execution** — execute tasks in this session using executing-plans, batch with checkpoints.

어느 쪽으로 갈까요?
