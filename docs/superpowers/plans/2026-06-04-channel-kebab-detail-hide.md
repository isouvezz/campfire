# 채널 케밥·상세 모달·숨김 구현 계획 (1차, TASK-6140 + TASK-6143)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 채널 톱니(⚙)를 케밥(⋯)으로 대체하고, 채널 타이틀 클릭 상세 모달 + 개인별 채널 숨김(즐겨찾기 자동 해제 포함) 기능을 추가한다.

**Architecture:** `DmHide`를 본뜬 `ChannelHide`(개인 뷰) 모델 + `POST/DELETE /channels/:id/hide` 라우트(숨김 시 즐겨찾기 동시 삭제). 채널 목록 payload에 per-user `isHidden` 머지. 프론트는 즐겨찾기와 동일한 이벤트 기반 refetch(`campfire:channels:refetch`)를 재사용하고, 사이드바 톱니를 전 사용자 케밥 메뉴로 교체, 타이틀 클릭으로 권한별 상세 모달을 연다. 숨긴 채널은 사이드바 최하단 "숨김 채널" 섹션으로 격리.

**Tech Stack:** Prisma/PostgreSQL, Next.js App Router API Routes, React + Zustand 없음(AppShell useState 채널 관리), vitest + @testing-library/react, Tailwind.

**Spec:** `docs/superpowers/specs/2026-06-04-channel-kebab-detail-hide-design.md`

**1차 범위 외(문서화된 한계):** 숨김 채널 알림 억제(#5), 멘션 시 일시 노출→읽으면 재숨김(#6). **1차에서는 숨겨도 알림은 현행대로 발생한다.**

---

## File Structure

**Backend**
- Modify: `prisma/schema.prisma` — `ChannelHide` 모델 + `User.channelHides` + `Channel.channelHides` 관계
- Create: `prisma/migrations/<timestamp>_add_channel_hide/migration.sql` — 오프라인 생성
- Create: `apps/web/src/app/api/v1/channels/[channelId]/hide/route.ts` — POST(숨김+즐겨찾기 삭제)/DELETE(해제)
- Modify: `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts` — `isHidden` 머지
- Modify: `packages/shared/src/contracts/index.ts` — `ChannelDto.isHidden?: boolean`

**Frontend**
- Create: `apps/web/src/hooks/use-channel-hide.ts` — hide/unhide + refetch 이벤트 (favorite 훅 미러)
- Create: `apps/web/src/components/ui/ChannelKebabMenu.tsx` — 케밥 드롭다운(포털, 아래 방향)
- Modify: `apps/web/src/components/ui/ChannelSettingsModal.tsx` — 상세 모달로 확장(권한 분기 + 즐겨찾기/숨김 액션)
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx` — 헤더 채널명 버튼화(상세 모달 진입)
- Modify: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx` — `SortableChannelItem` 케밥(전 사용자) + 숨김 필터 + "숨김 채널" 섹션
- Modify: `apps/web/src/components/layout/AppShell.tsx` — hide 핸들러 배선 + 상세 모달 상태

---

## Task 1: `ChannelHide` 모델 + 관계 + 오프라인 마이그레이션

**Files:**
- Modify: `prisma/schema.prisma` (User 관계 ~121, Channel 관계 ~387, DmHide 모델 ~649-662 뒤)
- Create: `prisma/migrations/<timestamp>_add_channel_hide/migration.sql`

- [ ] **Step 1: User 모델에 관계 추가**

`prisma/schema.prisma`의 `model User` 안, `dmHides             DmHide[]`(라인 121) 바로 아래에 추가:

```prisma
  channelHides        ChannelHide[]
```

- [ ] **Step 2: Channel 모델에 관계 추가**

`model Channel` 안, `dmHides           DmHide[]`(라인 387) 바로 아래에 추가:

```prisma
  channelHides      ChannelHide[]
```

- [ ] **Step 3: `ChannelHide` 모델 정의**

`DmHide` 모델 블록(라인 649-662) 바로 뒤에 추가:

```prisma
/// 본인만 채널을 사이드바에서 숨기는 테이블(개인 뷰). TASK-6143.
/// spec: docs/superpowers/specs/2026-06-04-channel-kebab-detail-hide-design.md
model ChannelHide {
  userId    String   @map("user_id")
  channelId String   @map("channel_id")
  hiddenAt  DateTime @default(now()) @map("hidden_at")

  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  channel Channel @relation(fields: [channelId], references: [id], onDelete: Cascade)

  @@id([userId, channelId])
  @@index([userId])
  @@map("channel_hides")
}
```

- [ ] **Step 4: Prisma client 생성으로 스키마 유효성 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec prisma generate --schema prisma/schema.prisma`
Expected: 에러 없이 "Generated Prisma Client" 출력. (스키마 문법/관계 오류 시 여기서 실패.)

- [ ] **Step 5: 오프라인 마이그레이션 SQL 생성**

워크트리엔 DB가 없으므로 `migrate dev` 대신 diff로 생성한다(reference: 오프라인 Prisma 마이그레이션). 먼저 디렉터리 결정 — 기존 마이그레이션 폴더의 타임스탬프 규칙(`YYYYMMDDHHMMSS_name`)을 따른다.

Run (한 줄):
```bash
env -u NODE_OPTIONS pnpm --filter @campfire/web exec prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --script
```
Expected: `CREATE TABLE "channel_hides" (...)` + `CREATE INDEX` + 2개의 `ADD CONSTRAINT ... FOREIGN KEY` SQL 출력.

- [ ] **Step 6: 마이그레이션 파일 작성**

`prisma/migrations/` 아래 기존 최신 폴더명보다 큰 타임스탬프로 새 폴더 생성하고, Step 5 출력 SQL을 `migration.sql`로 저장한다. 예상 내용(diff 출력 그대로 — 실제 출력으로 대체):

```sql
-- CreateTable
CREATE TABLE "channel_hides" (
    "user_id" TEXT NOT NULL,
    "channel_id" TEXT NOT NULL,
    "hidden_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "channel_hides_pkey" PRIMARY KEY ("user_id","channel_id")
);

-- CreateIndex
CREATE INDEX "channel_hides_user_id_idx" ON "channel_hides"("user_id");

-- AddForeignKey
ALTER TABLE "channel_hides" ADD CONSTRAINT "channel_hides_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "channel_hides" ADD CONSTRAINT "channel_hides_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
```

> 주의: `users`/`channels` 실제 테이블명은 diff 출력이 정답이다(스키마 @@map 기준). diff 출력을 그대로 저장할 것.

- [ ] **Step 7: 커밋**

```bash
env -u NODE_OPTIONS git add prisma/schema.prisma prisma/migrations apps/web/src/generated 2>/dev/null; \
env -u NODE_OPTIONS git add prisma/schema.prisma prisma/migrations; \
env -u NODE_OPTIONS git commit -m "feat(db): ChannelHide 모델 + 오프라인 마이그레이션 추가"
```

---

## Task 2: hide API 라우트 (POST 숨김 + 즐겨찾기 자동 해제 / DELETE 해제)

**Files:**
- Create: `apps/web/src/app/api/v1/channels/[channelId]/hide/route.ts`
- Test: `apps/web/src/app/api/v1/channels/[channelId]/hide/route.test.ts`

참조 패턴: `apps/web/src/app/api/v1/channels/[channelId]/favorite/route.ts`(전체 구조), `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts`(enrollment 게이트).

- [ ] **Step 1: 실패 테스트 작성**

기존 라우트 테스트의 prisma/auth 모킹 방식을 먼저 확인한다:
Run: `ls apps/web/src/app/api/v1/channels/[channelId]/` 그리고 해당 디렉터리에 `*.test.ts`가 있으면 그 모킹 스타일을 그대로 따른다. 없으면 아래 골격을 사용한다.

`hide/route.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    channel: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    channelHide: { upsert: vi.fn(), deleteMany: vi.fn() },
    userChannelFavorite: { deleteMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { POST, DELETE } from './route';

const ctx = { params: Promise.resolve({ channelId: 'ch-1' }) };

beforeEach(() => {
  vi.clearAllMocks();
  (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: 'u-1', role: 'STUDENT' } });
  (prisma.channel.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'ch-1', classId: 'cls-1', type: 'TEXT' });
  (prisma.enrollment.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ userId: 'u-1', classId: 'cls-1', role: 'STUDENT' });
  (prisma.$transaction as ReturnType<typeof vi.fn>).mockImplementation(async (fn) => fn(prisma));
});

describe('POST /channels/:id/hide', () => {
  it('숨김 시 ChannelHide upsert + 같은 채널 즐겨찾기 삭제', async () => {
    const res = await POST(new Request('http://x', { method: 'POST' }), ctx);
    expect(res.status).toBe(200);
    expect(prisma.channelHide.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_channelId: { userId: 'u-1', channelId: 'ch-1' } },
    }));
    expect(prisma.userChannelFavorite.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u-1', channelId: 'ch-1' } });
  });

  it('enrollment 없으면 403', async () => {
    (prisma.enrollment.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    const res = await POST(new Request('http://x', { method: 'POST' }), ctx);
    expect(res.status).toBe(403);
  });

  it('미인증이면 401', async () => {
    (auth as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    const res = await POST(new Request('http://x', { method: 'POST' }), ctx);
    expect(res.status).toBe(401);
  });
});

describe('DELETE /channels/:id/hide', () => {
  it('숨김 해제 시 deleteMany 호출', async () => {
    const res = await DELETE(new Request('http://x', { method: 'DELETE' }), ctx);
    expect(res.status).toBe(200);
    expect(prisma.channelHide.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u-1', channelId: 'ch-1' } });
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run "src/app/api/v1/channels/[channelId]/hide/route.test.ts"`
Expected: FAIL — `./route` 모듈 없음.

- [ ] **Step 3: 라우트 구현**

`hide/route.ts`:

```typescript
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

type RouteContext = { params: Promise<{ channelId: string }> };

async function requireAccess(channelId: string) {
  const session = await auth();
  if (!session?.user) {
    return { error: NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 }) };
  }
  const userId = session.user.id;
  const channel = await prisma.channel.findUnique({ where: { id: channelId } });
  if (!channel) {
    return { error: NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 }) };
  }
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId, classId: channel.classId } },
  });
  if (!enrollment) {
    return { error: NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 }) };
  }
  return { userId };
}

/**
 * 채널 숨김(개인 뷰). enrollment 보유자 전원 가능.
 * 숨길 때 같은 채널의 즐겨찾기를 함께 삭제(즐겨찾기+숨김 동시 상태 방지) — 한 트랜잭션.
 */
export const POST = withErrorHandler(async (_req: Request, ctx: RouteContext) => {
  const { channelId } = await ctx.params;
  const access = await requireAccess(channelId);
  if (access.error) return access.error;
  const userId = access.userId;

  await prisma.$transaction(async (tx) => {
    await tx.channelHide.upsert({
      where: { userId_channelId: { userId, channelId } },
      create: { userId, channelId },
      update: {},
    });
    await tx.userChannelFavorite.deleteMany({ where: { userId, channelId } });
  });

  return NextResponse.json({ data: { ok: true } });
});

/** 채널 숨김 해제. */
export const DELETE = withErrorHandler(async (_req: Request, ctx: RouteContext) => {
  const { channelId } = await ctx.params;
  const access = await requireAccess(channelId);
  if (access.error) return access.error;

  await prisma.channelHide.deleteMany({ where: { userId: access.userId, channelId } });
  return NextResponse.json({ data: { ok: true } });
});
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run "src/app/api/v1/channels/[channelId]/hide/route.test.ts"`
Expected: PASS (5 tests).

- [ ] **Step 5: 커밋**

```bash
env -u NODE_OPTIONS git add "apps/web/src/app/api/v1/channels/[channelId]/hide"; \
env -u NODE_OPTIONS git commit -m "feat(api): 채널 숨김/해제 라우트 + 즐겨찾기 자동 해제"
```

---

## Task 3: 채널 목록 payload에 `isHidden` 머지 + `ChannelDto` 타입

**Files:**
- Modify: `packages/shared/src/contracts/index.ts:25-39` (`ChannelDto`)
- Modify: `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts:70-95` (GET payload)
- Test: `apps/web/src/app/api/v1/classes/[classId]/channels/route.test.ts` (있으면 확장, 없으면 생략 — Step 4 메모 참조)

- [ ] **Step 1: `ChannelDto`에 `isHidden` 추가**

`packages/shared/src/contracts/index.ts`의 `ChannelDto`에서 `isFavorited?: boolean;`(라인 35) 아래에 추가:

```typescript
  /** 본인이 숨긴 채널 여부(개인 뷰). */
  isHidden?: boolean;
```

- [ ] **Step 2: 채널 목록 라우트에서 ChannelHide 조회 + 머지**

`apps/web/src/app/api/v1/classes/[classId]/channels/route.ts`에서 `favoriteByChannel` Map 생성부(라인 72-78) 바로 아래에 ChannelHide 조회를 추가:

```typescript
  const hides = channelIds.length > 0
    ? await prisma.channelHide.findMany({
        where: { userId: session.user.id, channelId: { in: channelIds } },
        select: { channelId: true },
      })
    : [];
  const hiddenByChannel = new Set(hides.map((h) => h.channelId));
```

그리고 `data` 매핑(라인 80-94)에서 `isFavorited: favoriteByChannel.has(ch.id),` 아래에 추가:

```typescript
    isHidden: hiddenByChannel.has(ch.id),
```

- [ ] **Step 3: 타입 빌드 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/shared build && env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck`
Expected: 에러 없음.

- [ ] **Step 4: (있으면) payload 테스트 확장**

Run: `ls "apps/web/src/app/api/v1/classes/[classId]/channels/"` 로 `route.test.ts` 존재 확인.
- 있으면: prisma 모킹에 `channelHide.findMany` 추가하고, 숨긴 채널이 `isHidden: true`로 직렬화되는지 검증하는 it 1개 추가 → 실패 확인 → (이미 Step 2에서 구현됨) 통과 확인.
- 없으면: 이 Step은 생략(라우트 통합 테스트 부재가 기존 컨벤션). Task 2에서 hide 로직은 이미 커버됨.

- [ ] **Step 5: 커밋**

```bash
env -u NODE_OPTIONS git add packages/shared/src/contracts/index.ts "apps/web/src/app/api/v1/classes/[classId]/channels"; \
env -u NODE_OPTIONS git commit -m "feat(api): 채널 목록 payload에 isHidden 추가"
```

---

## Task 4: `use-channel-hide.ts` 훅 (favorite 훅 미러)

**Files:**
- Create: `apps/web/src/hooks/use-channel-hide.ts`
- Test: `apps/web/src/hooks/use-channel-hide.test.ts`

참조: `apps/web/src/hooks/use-channel-favorite.ts`(전체 — 이벤트 기반 refetch 패턴).

- [ ] **Step 1: 실패 테스트 작성**

`use-channel-hide.test.ts`:

```typescript
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { hideChannel, unhideChannel } from './use-channel-hide';

beforeEach(() => { vi.restoreAllMocks(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('hideChannel', () => {
  it('POST /channels/:id/hide 호출', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { ok: true } }) });
    vi.stubGlobal('fetch', fetchMock);
    await hideChannel('ch-1');
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/channels/ch-1/hide', { method: 'POST' });
  });

  it('실패 응답이면 throw', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) }));
    await expect(hideChannel('ch-1')).rejects.toThrow();
  });
});

describe('unhideChannel', () => {
  it('DELETE /channels/:id/hide 호출', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { ok: true } }) });
    vi.stubGlobal('fetch', fetchMock);
    await unhideChannel('ch-1');
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/channels/ch-1/hide', { method: 'DELETE' });
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/hooks/use-channel-hide.test.ts`
Expected: FAIL — 모듈 없음.

- [ ] **Step 3: 훅 구현**

`use-channel-hide.ts`:

```typescript
'use client';

import { useState, useCallback } from 'react';

async function call(channelId: string, method: 'POST' | 'DELETE'): Promise<void> {
  const res = await fetch(`/api/v1/channels/${channelId}/hide`, { method });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error?.message ?? `Channel hide ${method} failed (status ${res.status})`);
  }
}

export async function hideChannel(channelId: string): Promise<void> {
  return call(channelId, 'POST');
}

export async function unhideChannel(channelId: string): Promise<void> {
  return call(channelId, 'DELETE');
}

/**
 * 채널 숨김/해제. 성공 시 `campfire:channels:refetch` 이벤트를 디스패치해
 * AppShell이 채널 목록을 재조회하고 isHidden/isFavorited 상태를 반영하게 한다
 * (use-channel-favorite와 동일 메커니즘 — 채널은 TanStack Query 미사용).
 */
export function useChannelHide() {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const run = useCallback(async (channelId: string, action: 'hide' | 'unhide') => {
    setIsPending(true);
    setError(null);
    try {
      await (action === 'hide' ? hideChannel(channelId) : unhideChannel(channelId));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('campfire:channels:refetch'));
      }
    } catch (e) {
      setError(e instanceof Error ? e : new Error(String(e)));
    } finally {
      setIsPending(false);
    }
  }, []);

  const hide = useCallback((channelId: string) => run(channelId, 'hide'), [run]);
  const unhide = useCallback((channelId: string) => run(channelId, 'unhide'), [run]);

  return { hide, unhide, isPending, error };
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/hooks/use-channel-hide.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 5: 커밋**

```bash
env -u NODE_OPTIONS git add apps/web/src/hooks/use-channel-hide.ts apps/web/src/hooks/use-channel-hide.test.ts; \
env -u NODE_OPTIONS git commit -m "feat(web): 채널 숨김/해제 훅 추가"
```

---

## Task 5: `ChannelKebabMenu` 컴포넌트 (포털 드롭다운, 아래 방향)

**Files:**
- Create: `apps/web/src/components/ui/ChannelKebabMenu.tsx`
- Test: `apps/web/src/components/ui/ChannelKebabMenu.test.tsx`

참조: `apps/web/src/components/ui/PortalPopover.tsx`(포털+fixed+rect+ESC+바깥클릭 패턴). PortalPopover는 위쪽으로만 열리므로 사이드바 행에는 아래 방향 메뉴를 별도 컴포넌트로 만든다.

- [ ] **Step 1: 실패 테스트 작성**

`ChannelKebabMenu.test.tsx`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ChannelKebabMenu } from './ChannelKebabMenu';

function setup(props: Partial<React.ComponentProps<typeof ChannelKebabMenu>> = {}) {
  const onToggleFavorite = vi.fn();
  const onHide = vi.fn();
  const onUnhide = vi.fn();
  render(
    <ChannelKebabMenu
      isFavorited={false}
      isHidden={false}
      onToggleFavorite={onToggleFavorite}
      onHide={onHide}
      onUnhide={onUnhide}
      {...props}
    />,
  );
  return { onToggleFavorite, onHide, onUnhide };
}

describe('ChannelKebabMenu', () => {
  it('케밥 클릭 시 즐겨찾기/숨기기 메뉴 노출', () => {
    setup();
    fireEvent.click(screen.getByLabelText('채널 메뉴'));
    expect(screen.getByText('즐겨찾기 등록')).toBeInTheDocument();
    expect(screen.getByText('숨기기')).toBeInTheDocument();
  });

  it('즐겨찾기 상태면 "즐겨찾기 해제" 라벨', () => {
    setup({ isFavorited: true });
    fireEvent.click(screen.getByLabelText('채널 메뉴'));
    expect(screen.getByText('즐겨찾기 해제')).toBeInTheDocument();
  });

  it('숨김 상태면 "숨김 해제" 노출 + 클릭 시 onUnhide', () => {
    const { onUnhide } = setup({ isHidden: true });
    fireEvent.click(screen.getByLabelText('채널 메뉴'));
    fireEvent.click(screen.getByText('숨김 해제'));
    expect(onUnhide).toHaveBeenCalled();
  });

  it('숨기기 클릭 시 onHide 호출', () => {
    const { onHide } = setup();
    fireEvent.click(screen.getByLabelText('채널 메뉴'));
    fireEvent.click(screen.getByText('숨기기'));
    expect(onHide).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/components/ui/ChannelKebabMenu.test.tsx`
Expected: FAIL — 모듈 없음.

- [ ] **Step 3: 컴포넌트 구현**

`ChannelKebabMenu.tsx`:

```typescript
'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical, Star, EyeOff, Eye } from 'lucide-react';

interface ChannelKebabMenuProps {
  isFavorited: boolean;
  isHidden: boolean;
  onToggleFavorite: () => void;
  onHide: () => void;
  onUnhide: () => void;
}

/**
 * 채널 행 케밥(⋯) — 전 사용자용 개인 액션 메뉴(즐겨찾기/숨김).
 * 사이드바 행은 아래로 열리는 게 자연스러워 PortalPopover(위 방향) 대신 별도 구현.
 * body 포털 + fixed로 사이드바 overflow 클리핑 회피, 트리거 rect로 위치 계산.
 */
export function ChannelKebabMenu({ isFavorited, isHidden, onToggleFavorite, onHide, onUnhide }: ChannelKebabMenuProps) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [style, setStyle] = useState<CSSProperties>();

  useLayoutEffect(() => {
    if (!open) return;
    const compute = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      setStyle({ top: r.bottom + 4, right: window.innerWidth - r.right });
    };
    compute();
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  function run(fn: () => void) {
    setOpen(false);
    fn();
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 opacity-0 transition-opacity hover:bg-zinc-700 hover:text-zinc-100 group-hover/ch:opacity-100"
        title="채널 메뉴"
        aria-label="채널 메뉴"
      >
        <MoreVertical size={14} />
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="fixed z-50 min-w-[140px] rounded-lg border border-[#202225] bg-[#2b2d31] py-1 shadow-xl" style={style}>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); run(onToggleFavorite); }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-zinc-300 hover:bg-[#35373c]"
            >
              <Star size={14} className={isFavorited ? 'fill-yellow-400 text-yellow-400' : ''} />
              {isFavorited ? '즐겨찾기 해제' : '즐겨찾기 등록'}
            </button>
            {isHidden ? (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); run(onUnhide); }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-zinc-300 hover:bg-[#35373c]"
              >
                <Eye size={14} /> 숨김 해제
              </button>
            ) : (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); run(onHide); }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-zinc-300 hover:bg-[#35373c]"
              >
                <EyeOff size={14} /> 숨기기
              </button>
            )}
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/components/ui/ChannelKebabMenu.test.tsx`
Expected: PASS (4 tests). (jsdom에서 createPortal/getBoundingClientRect 동작 — PortalPopover.test.tsx와 동일 환경.)

- [ ] **Step 5: 커밋**

```bash
env -u NODE_OPTIONS git add apps/web/src/components/ui/ChannelKebabMenu.tsx apps/web/src/components/ui/ChannelKebabMenu.test.tsx; \
env -u NODE_OPTIONS git commit -m "feat(web): 채널 케밥 메뉴 컴포넌트(즐겨찾기/숨김)"
```

---

## Task 6: `ChannelSettingsModal` → 상세 모달 확장 (권한 분기 + 즐겨찾기/숨김)

**Files:**
- Modify: `apps/web/src/components/ui/ChannelSettingsModal.tsx`
- Test: `apps/web/src/components/ui/ChannelSettingsModal.test.tsx`

기존 동작(매니저 이름·주제 수정/삭제)은 유지하면서, props로 권한·즐겨찾기·숨김 액션을 받아 수강생에겐 읽기전용 + 즐겨찾기/숨김만 노출한다.

- [ ] **Step 1: props 확장**

`ChannelSettingsModalProps`(라인 9-19)에 추가:

```typescript
  /** 편집·삭제 권한(매니저). false면 이름·주제 읽기전용 + 위험영역 숨김. */
  canEdit?: boolean;
  isFavorited?: boolean;
  isHidden?: boolean;
  onToggleFavorite?: () => void;
  onHide?: () => void;
  onUnhide?: () => void;
```

구조분해(라인 21-31)에도 동일 항목 추가: `canEdit = true, isFavorited = false, isHidden = false, onToggleFavorite, onHide, onUnhide,`
(기본 `canEdit = true`로 기존 호출부 하위호환 — 기존 사이드바 사용처는 매니저 전용이었음.)

- [ ] **Step 2: 개인 액션 섹션 추가 (모달 본문 상단, 채널 정보 블록 아래)**

채널 정보 블록(라인 84-90) 바로 아래에 즐겨찾기/숨김 액션 행 추가:

```tsx
            {/* 개인 설정 — 전 사용자 */}
            <div className="flex gap-2">
              {onToggleFavorite && (
                <button
                  type="button"
                  onClick={onToggleFavorite}
                  className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-700"
                >
                  <Star size={14} className={isFavorited ? 'fill-yellow-400 text-yellow-400' : ''} />
                  {isFavorited ? '즐겨찾기 해제' : '즐겨찾기'}
                </button>
              )}
              {isHidden ? (
                onUnhide && (
                  <button type="button" onClick={onUnhide} className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-700">
                    <Eye size={14} /> 숨김 해제
                  </button>
                )
              ) : (
                onHide && (
                  <button type="button" onClick={onHide} className="flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-700">
                    <EyeOff size={14} /> 숨기기
                  </button>
                )
              )}
            </div>
```

import에 추가(라인 5): `import { X, Trash2, Star, Eye, EyeOff } from 'lucide-react';`

- [ ] **Step 3: 편집/삭제를 `canEdit` 게이트**

- 채널명 input(라인 97-106): `readOnly={!canEdit}` 추가 + `!canEdit`이면 `disabled` 스타일(`disabled:opacity-70`). 또는 `canEdit && (...)`로 input을, `!canEdit`이면 읽기전용 표시(`<p>{channelName}</p>`)로 분기. 간결성 위해 `disabled={!canEdit}`만 추가하고 저장 버튼 영역을 `canEdit &&`로 감싼다.
- 채널 토픽 input(라인 114-123): 동일하게 `disabled={!canEdit}`.
- 저장 버튼 블록(라인 127-136): `{canEdit && ( ... )}`로 감싼다.
- 위험 영역/공지 안내 블록(라인 138-174): `{canEdit && ( ... )}`로 감싼다. (수강생은 삭제·공지 안내 미노출.)
- 헤더 제목(라인 77): `canEdit ? '채널 설정' : '채널 정보'`.

- [ ] **Step 4: 실패 테스트 작성**

`ChannelSettingsModal.test.tsx`:

```typescript
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ChannelSettingsModal } from './ChannelSettingsModal';

const base = {
  isOpen: true,
  channelId: 'ch-1',
  channelName: '공지',
  channelDescription: '주제',
  channelType: 'TEXT',
  isPrivate: false,
  onClose: vi.fn(),
  onUpdate: vi.fn(),
  onDelete: vi.fn(),
};

describe('ChannelSettingsModal 권한 분기', () => {
  it('canEdit=false면 채널 삭제 버튼 미노출 + 제목 "채널 정보"', () => {
    render(<ChannelSettingsModal {...base} canEdit={false} onToggleFavorite={vi.fn()} onHide={vi.fn()} />);
    expect(screen.queryByText('채널 삭제')).not.toBeInTheDocument();
    expect(screen.getByText('채널 정보')).toBeInTheDocument();
  });

  it('canEdit=true(기본)면 채널 삭제 버튼 노출', () => {
    render(<ChannelSettingsModal {...base} />);
    expect(screen.getByText('채널 삭제')).toBeInTheDocument();
  });

  it('onHide 제공 시 숨기기 버튼 노출, isHidden이면 숨김 해제', () => {
    const { rerender } = render(<ChannelSettingsModal {...base} canEdit={false} onHide={vi.fn()} onUnhide={vi.fn()} />);
    expect(screen.getByText('숨기기')).toBeInTheDocument();
    rerender(<ChannelSettingsModal {...base} canEdit={false} isHidden onHide={vi.fn()} onUnhide={vi.fn()} />);
    expect(screen.getByText('숨김 해제')).toBeInTheDocument();
  });
});
```

- [ ] **Step 5: 테스트 통과 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web exec vitest run src/components/ui/ChannelSettingsModal.test.tsx`
Expected: PASS (3 tests).

- [ ] **Step 6: 커밋**

```bash
env -u NODE_OPTIONS git add apps/web/src/components/ui/ChannelSettingsModal.tsx apps/web/src/components/ui/ChannelSettingsModal.test.tsx; \
env -u NODE_OPTIONS git commit -m "feat(web): 채널 설정 모달을 권한별 상세 모달로 확장"
```

---

## Task 7: ChatPanel 헤더 채널명 → 클릭 시 상세 모달 진입 (AppShell 배선)

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx` (헤더 채널명 ~441-462, props ~50-83)
- Modify: `apps/web/src/components/layout/AppShell.tsx` (모달 상태 + 핸들러 + ChatPanel/ChatSidebar에 prop 전달)

- [ ] **Step 1: ChatPanel에 `onOpenChannelDetail` prop 추가**

`ChatPanel` props 인터페이스(라인 ~50-60, `onToggleFavorite?` 근처)에 추가:

```typescript
  onOpenChannelDetail?: () => void;
```
구조분해(라인 ~83)에도 `onOpenChannelDetail,` 추가.

- [ ] **Step 2: 데스크톱 채널명을 버튼화 (TEXT/ANNOUNCEMENT만, DM 제외)**

`ChatPanel.tsx` 데스크톱 채널명 블록에서, TEXT 분기의 `<span>{channelName}</span>`(라인 ~462 `# channelName` 렌더)을 클릭 가능한 버튼으로 감싼다. DM/ANNOUNCEMENT 헤더 동작은 유지하되, `onOpenChannelDetail`이 있으면 TEXT·ANNOUNCEMENT 채널명에 클릭 핸들러를 부여:

TEXT 분기(라인 ~447-462, `<span>{channelName ? \`# ${channelName}\` : '#'}</span>`로 끝나는 `<>...</>`)에서 채널명 span을 버튼으로:

```tsx
                  {onOpenChannelDetail ? (
                    <button
                      type="button"
                      onClick={onOpenChannelDetail}
                      className="rounded px-1 -mx-1 hover:bg-white/10 truncate"
                      title="채널 정보"
                    >
                      {channelName ? `# ${channelName}` : '#'}
                    </button>
                  ) : (
                    <span>{channelName ? `# ${channelName}` : '#'}</span>
                  )}
```

ANNOUNCEMENT 분기(라인 ~437 `<span className="text-amber-300">{channelName}</span>`)도 동일하게 `onOpenChannelDetail` 있으면 버튼으로 감싼다(클래스는 기존 amber 유지).

> 주의: NUL 바이트 없는 파일이므로 일반 Edit 가능. 들여쓰기/기존 SVG 보존에 유의.

- [ ] **Step 3: AppShell에 상세 모달 상태 + 핸들러 추가**

`apps/web/src/components/layout/AppShell.tsx`:
- `useChannelHide` import 추가: `import { useChannelHide } from '@/hooks/use-channel-hide';`
- `favoriteMutation` 선언(라인 133) 근처에 추가:
  ```typescript
  const channelHide = useChannelHide();
  const [detailChannel, setDetailChannel] = useState<ChannelDto | null>(null);
  ```
- ChatPanel 사용처(라인 ~1107 `onToggleFavorite` 근처)에 prop 추가:
  ```tsx
  onOpenChannelDetail={() => { if (selectedChannel) setDetailChannel(selectedChannel); }}
  ```
- AppShell JSX 말미(다른 모달들과 같은 위치)에 상세 모달 렌더 추가:
  ```tsx
  {detailChannel && (
    <ChannelSettingsModal
      isOpen
      channelId={detailChannel.id}
      channelName={detailChannel.name}
      channelDescription={detailChannel.description}
      channelType={detailChannel.type}
      isPrivate={detailChannel.isPrivate ?? false}
      canEdit={session?.user?.role === 'ADMIN' || isManagementRole(currentClassRole)}
      isFavorited={detailChannel.isFavorited ?? false}
      isHidden={detailChannel.isHidden ?? false}
      onToggleFavorite={() => favoriteMutation.mutate(detailChannel.id)}
      onHide={() => { channelHide.hide(detailChannel.id); setDetailChannel(null); }}
      onUnhide={() => { channelHide.unhide(detailChannel.id); setDetailChannel(null); }}
      onClose={() => setDetailChannel(null)}
      onUpdate={(id, name, desc) => { handleUpdateChannel(id, name, desc); setDetailChannel(null); }}
      onDelete={(id) => { handleDeleteChannel(id); setDetailChannel(null); }}
    />
  )}
  ```

> 확정된 실제 심볼(AppShell): 매니저 게이트 `session?.user?.role === 'ADMIN' || isManagementRole(currentClassRole)`(라인 1088 `canManage`와 동일), 채널 수정/삭제 핸들러 `handleUpdateChannel`(라인 885)/`handleDeleteChannel`(라인 860). `isManagementRole`은 이미 import됨(라인 39). `ChannelSettingsModal`이 AppShell에 미import면 import 추가.

- [ ] **Step 4: 타입/빌드 확인 + 수동 스모크**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck`
Expected: 에러 없음.

상세 모달은 Task 6에서 RTL로 커버됨. 헤더 클릭 진입은 통합 동작이라 Task 10의 런타임 검증에서 확인.

- [ ] **Step 5: 커밋**

```bash
env -u NODE_OPTIONS git add apps/web/src/features/chat/components/ChatPanel.tsx apps/web/src/components/layout/AppShell.tsx; \
env -u NODE_OPTIONS git commit -m "feat(web): 채널 헤더 타이틀 클릭으로 상세 모달 열기"
```

---

## Task 8: ChatSidebar `SortableChannelItem` 케밥 교체 (전 사용자) + 핸들러 배선

**Files:**
- Modify: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx` (SortableChannelItem 841-926, 사용처 238-248/775-816, props 36~)
- Modify: `apps/web/src/components/layout/AppShell.tsx` (ChatSidebar에 hide 핸들러 prop 전달)

- [ ] **Step 1: ChatSidebar props에 hide 콜백 추가**

`ChatSidebarProps`(라인 36~)에 `onUpdateChannel`/`onDeleteChannel` 근처로 추가:

```typescript
  onToggleFavoriteChannel?: (channelId: string) => void;
  onHideChannel?: (channelId: string) => void;
  onUnhideChannel?: (channelId: string) => void;
```
컴포넌트 구조분해에도 동일 추가.

- [ ] **Step 2: `SortableChannelItem`에 케밥 props 추가 + 렌더 교체**

`SortableChannelItem` 시그니처(라인 841-855)에 추가:

```typescript
  isHidden: boolean;
  onToggleFavorite: () => void;
  onHide: () => void;
  onUnhide: () => void;
```
(`onSettings`는 유지 — 호환을 위해 남기되 더 이상 렌더에 쓰지 않음. 사용처가 모두 케밥으로 바뀌면 Step 5에서 제거.)

라인 911-922의 `{canManage && (<button ... Settings ...>)}` 블록을 케밥으로 교체:

```tsx
        <ChannelKebabMenu
          isFavorited={ch.isFavorited ?? false}
          isHidden={isHidden}
          onToggleFavorite={onToggleFavorite}
          onHide={onHide}
          onUnhide={onUnhide}
        />
```

import 추가(라인 17 근처): `import { ChannelKebabMenu } from '@/components/ui/ChannelKebabMenu';`
`Settings` import는 VOICE 채널 톱니(라인 328)에서 여전히 사용 중이므로 **제거하지 않는다**(VOICE는 본 범위 외).

- [ ] **Step 3: 사용처(Favorites/Categories)에서 케밥 props 전달**

세 군데 `<SortableChannelItem ... onSettings={...} />`(라인 238-248, 775-785, 806-816) 각각에 추가:

```tsx
                isHidden={ch.isHidden ?? false}
                onToggleFavorite={() => onToggleFavoriteChannel?.(ch.id)}
                onHide={() => onHideChannel?.(ch.id)}
                onUnhide={() => onUnhideChannel?.(ch.id)}
```
(`ch as ChannelDto` 캐스트가 있는 카테고리 사용처는 `(ch as ChannelDto).isHidden` 형태로.)

- [ ] **Step 4: AppShell에서 핸들러 전달**

`apps/web/src/components/layout/AppShell.tsx`에서 ChatSidebar는 JSX가 아니라 **props 객체**로 전달된다(라인 1000-1001 `onUpdateChannel: handleUpdateChannel,` 형태). 그 객체에 같은 스타일로 추가:

```tsx
            onToggleFavoriteChannel: (id) => favoriteMutation.mutate(id),
            onHideChannel: (id) => channelHide.hide(id),
            onUnhideChannel: (id) => channelHide.unhide(id),
```

- [ ] **Step 5: 미사용 `onSettings` 정리(YAGNI)**

세 사용처에서 `onSettings={...}`를 제거하고, `SortableChannelItem` 시그니처/타입에서도 `onSettings` 제거. 단 `setSettingsChannel` state와 `ChannelSettingsModal`(라인 465-477) 사용처는 **남겨둔다** — 매니저가 케밥이 아닌 경로로 설정 모달을 여는 잔존 트리거가 없다면 함께 제거. (제거 시 `import { ChannelSettingsModal }`도 정리.)

> 판단 기준: 타이틀 클릭(Task 7)이 상세 모달 진입의 단일 경로가 되므로, ChatSidebar 내부의 `settingsChannel`/`ChannelSettingsModal`/`setSettingsChannel`은 더 이상 트리거되지 않는다 → 모두 제거(데드코드). 제거 후 `Settings` import가 VOICE에서만 쓰이는지 재확인.

- [ ] **Step 6: 타입/린트 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck && env -u NODE_OPTIONS pnpm --filter @campfire/web lint`
Expected: 에러 없음(미사용 import/변수 0).

- [ ] **Step 7: 커밋**

```bash
env -u NODE_OPTIONS git add apps/web/src/components/layout/sidebars/ChatSidebar.tsx apps/web/src/components/layout/AppShell.tsx; \
env -u NODE_OPTIONS git commit -m "feat(web): 사이드바 채널 톱니를 전 사용자 케밥으로 교체"
```

---

## Task 9: 숨김 필터 + "숨김 채널" 사이드바 섹션

**Files:**
- Modify: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx` (favoriteChannels memo 134-140, ChannelSectionBody 채널 필터 567~, 최하단 섹션 렌더)

- [ ] **Step 1: 즐겨찾기에서 숨김 채널 제외**

`favoriteChannels` memo(라인 134-140)의 filter에 `!ch.isHidden` 추가:

```typescript
        .filter((ch) => ch.type !== 'DM' && ch.type !== 'VOICE' && ch.isFavorited && !ch.isHidden)
```

- [ ] **Step 2: 일반 채널 카테고리에서 숨김 채널 제외**

`ChannelSectionBody` 내 `textChannels` 계산(라인 567 `const textChannels = allTextChannels.filter((ch) => !ch.isFavorited);`)에 `&& !ch.isHidden` 추가:

```typescript
  const textChannels = allTextChannels.filter((ch) => !ch.isFavorited && !ch.isHidden);
```

> `allTextChannels`가 categories 그룹화의 소스이므로 여기서 빼면 일반 카테고리·미분류 모두에서 숨김 채널이 사라진다. VOICE 채널은 별도 경로이며 본 범위 외이므로 건드리지 않는다.

- [ ] **Step 3: "숨김 채널" 섹션 렌더 (사이드바 최하단, DM 섹션 위 또는 아래)**

ChatSidebar 본문에서 채널 섹션(`ChannelSectionBody`) 블록과 DM 섹션 사이에, 숨김 채널이 있을 때만 접기 가능한 섹션을 추가. 숨김 목록 memo를 컴포넌트 상단(`favoriteChannels` memo 아래)에 추가:

```typescript
  const hiddenChannels = useMemo(
    () => channels
      .filter((ch) => ch.type !== 'DM' && ch.type !== 'VOICE' && ch.isHidden)
      .sort((a, b) => a.name.localeCompare(b.name)),
    [channels],
  );
```

접힘 상태는 기존 `safeSessionStorage`(이미 import됨) 사용. 렌더(DM 섹션 `{selectedClassId && (...)}` 직전):

```tsx
        {selectedClassId && hiddenChannels.length > 0 && (
          <div className="px-2 py-2">
            <button
              type="button"
              onClick={() => setHiddenCollapsed((v) => !v)}
              className="flex w-full items-center gap-1 px-1 py-0.5 text-[12px] font-semibold uppercase tracking-wider text-zinc-400 hover:text-zinc-200"
            >
              <span className="flex-1 text-left">숨김 채널</span>
              <span className="text-zinc-600">{hiddenChannels.length}</span>
            </button>
            {!hiddenCollapsed && (
              <ul className="mt-1 space-y-1">
                {hiddenChannels.map((ch) => (
                  <SortableChannelItem
                    key={ch.id}
                    ch={ch}
                    isActive={selectedChannelId === ch.id}
                    unread={effectiveUnread.get(ch.id) ?? 0}
                    hasUnread={effectiveHasUnread.get(ch.id) ?? false}
                    threadReplyUnread={effectiveThreadUnread?.get(ch.id) ?? 0}
                    canManage={canCreateChannel}
                    isDraggable={false}
                    isHidden
                    onSelect={() => onChannelSelect(ch)}
                    onToggleFavorite={() => onToggleFavoriteChannel?.(ch.id)}
                    onHide={() => onHideChannel?.(ch.id)}
                    onUnhide={() => onUnhideChannel?.(ch.id)}
                  />
                ))}
              </ul>
            )}
          </div>
        )}
```

`hiddenCollapsed` state를 컴포넌트 상단에 추가:

```typescript
  const [hiddenCollapsed, setHiddenCollapsed] = useState(false);
```

> 숨김 채널 행은 드래그 비활성(`isDraggable={false}`) — 정렬 대상 아님. 케밥에서 "숨김 해제"가 노출된다(isHidden=true).

- [ ] **Step 4: 타입/린트 확인**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web typecheck && env -u NODE_OPTIONS pnpm --filter @campfire/web lint`
Expected: 에러 없음.

- [ ] **Step 5: 커밋**

```bash
env -u NODE_OPTIONS git add apps/web/src/components/layout/sidebars/ChatSidebar.tsx; \
env -u NODE_OPTIONS git commit -m "feat(web): 숨김 채널 필터 + '숨김 채널' 사이드바 섹션"
```

---

## Task 10: 전체 검증 + 회귀 확인

**Files:** 없음(검증 전용)

- [ ] **Step 1: 단위 테스트 전체**

Run: `env -u NODE_OPTIONS pnpm --filter @campfire/web test`
Expected: 신규 테스트(Task 2/4/5/6) 포함 전체 PASS.

- [ ] **Step 2: 전체 검증**

Run: `env -u NODE_OPTIONS pnpm verify`
Expected: lint + typecheck + test 모두 exit 0.

- [ ] **Step 3: 회귀 체크리스트 (코드 리딩 + 가능 시 로컬 런타임)**

- 매니저 타이틀 클릭 → 상세 모달에서 이름·주제 수정/삭제 동작(기존 ChannelSettingsModal 동작 유지).
- 수강생 타이틀 클릭 → 읽기전용 + 즐겨찾기/숨기기만.
- 케밥(전 사용자) → 즐겨찾기 토글, 숨기기 → 사이드바에서 즉시 빠지고 "숨김 채널" 섹션 등장.
- 숨김 시 즐겨찾기 동시 해제(payload isFavorited=false).
- "숨김 해제" → 원래 카테고리 복귀.
- VOICE 채널 톱니/동작 변화 없음(범위 외).
- DM 헤더 프로필 팝업·DM 숨기기(X) 변화 없음.
- 즐겨찾기 드래그 정렬 유지.

- [ ] **Step 4: 최종 리뷰 서브에이전트 (subagent-driven 사용 시)**

전체 구현에 대해 코드 리뷰 서브에이전트 1회 디스패치(requesting-code-review 템플릿). 직렬화(payload)·트랜잭션(hide+favorite 삭제)·권한 게이트 중심 점검.

- [ ] **Step 5: PR 생성 (머지·배포는 오너 명시 승인 후)**

```bash
env -u NODE_OPTIONS git push -u origin feat/channel-kebab-detail-hide
env -u NODE_OPTIONS gh pr create --fill --base main
```
PR 본문에 1차 한계(알림 억제·멘션 예외는 2차) 명시. 머지/배포는 오너 승인 대기.

---

## Self-Review 메모

- **Spec 커버리지:** 상세 모달(Task 6·7), 케밥 전 사용자(Task 5·8), 즐겨찾기/숨김/해제(Task 2·4·6·8), 숨김 카테고리(Task 9), 숨김 시 즐겨찾기 자동 해제(Task 2), isHidden payload(Task 3), 톱니 제거 순서(Task 7 타이틀 배선 → Task 8 케밥 교체) — 모두 매핑됨.
- **타입 일관성:** `isHidden`(ChannelDto), `hide/unhide`(useChannelHide), `onToggleFavorite/onHide/onUnhide`(ChannelKebabMenu·ChannelSettingsModal·SortableChannelItem) 명칭 통일.
- **범위 외 명시:** 알림 억제(#5)·멘션 예외(#6)는 2차. VOICE 채널·DM은 본 범위 미수정.
- **검증 의존:** Task 7/9의 통합 동작(헤더 클릭·사이드바 필터)은 단위 테스트로 일부만 커버 → Task 10에서 런타임/코드리딩 회귀 확인.
