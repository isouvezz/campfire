# 채널별 알림 레벨 (멘션만 / 끄기) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 채널마다 사용자별 알림 레벨(`MENTIONS` 기본 / `NONE`=끄기)을 서버에 저장하고, `NONE` 채널은 데스크톱 알림·푸시·소리를 모두 억제한다.

**Architecture:** `UserChannelFavorite`(per-user 채널 토글 + 토글 라우트 + 채널 목록 합류) 패턴을 그대로 미러링한다. 신규 Prisma 모델 1개 + enum, 토글 PUT 라우트, 채널 GET 합류, 푸시 백엔드의 `NONE` 수신자 필터, 그리고 클라이언트의 기존 `isChannelMuted`/`toggleMuteChannel`를 **시그니처 유지한 채** localStorage → 서버 백드 인메모리 셋으로 교체한다. 기본값 `MENTIONS`에서는 배포 전과 동작이 100% 동일하다.

**Tech Stack:** Next.js 14 App Routes, Prisma/PostgreSQL, Socket.io(apps/api), Zustand 미사용(모듈 인메모리 셋 + `campfire:mute-changed` 이벤트), Vitest.

**스펙:** `docs/superpowers/specs/2026-06-04-channel-notification-level-design.md`

---

## File Structure

신규:
- `apps/web/src/app/api/v1/channels/[channelId]/notification/route.ts` — 레벨 설정 PUT.
- `apps/web/src/app/api/v1/channels/[channelId]/notification/route.test.ts` — 라우트 테스트.
- `apps/api/src/lib/push/mute-filter.ts` — 순수 수신자 필터.
- `apps/api/src/lib/push/mute-filter.test.ts` — 필터 단위 테스트.

수정:
- `prisma/schema.prisma` — `ChannelNotifLevel` enum + `ChannelNotificationSetting` 모델 + `User`/`Channel` 역방향 relation.
- `packages/shared/src/contracts/index.ts` — `ChannelDto.notifLevel?`.
- `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts` — GET에 `notifLevel` 합류.
- `apps/api/src/socket/chat-handler.ts` — 푸시 수신자에서 `NONE` 제외.
- `apps/web/src/lib/notification-settings.ts` — muted 부분을 서버 백드 인메모리 셋 + `hydrateMutedChannels` + 비동기 PUT로 교체(시그니처 유지).
- `apps/web/src/lib/notification-settings.test.ts` — 신규 테스트(파일 없음 → 생성).
- `apps/web/src/lib/mention-toast.ts` + `apps/web/src/lib/mention-toast.test.ts` — `isMuted` 인자 추가.
- `apps/web/src/components/layout/AppShell.tsx` — 채널 hydrate + 데스크톱 알림 게이팅.
- `apps/web/src/features/chat/components/ChatPanel.tsx` — 열린 채널이 hydrate/토글을 즉시 반영하도록 `campfire:mute-changed` 구독.

**변경 불필요(시그니처 유지로 자동 적용):** `useMessages.ts:257`(소리), `useThreadReplyNotifications.ts:106`(스레드), `ChatSidebar.tsx:867`(시각) — 모두 기존 `isChannelMuted(channelId)`를 그대로 호출하며, 셋의 소스만 바뀐다.

---

## Task 1: Prisma 모델 + enum (Review Gate)

> ⚠️ **Review Gate**: Prisma 마이그레이션은 금지/리뷰 영역(CONSTITUTION 1.2, DoD). 워크트리엔 DB가 없다. 이 태스크는 **스키마 + offline 생성 SQL까지만** 만들고, `migrate` 적용은 오너 승인(ESCALATION) 후 운영에서 수행한다. 스키마/SQL 작성 자체는 진행 가능.

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<timestamp>_channel_notification_setting/migration.sql` (offline diff로 생성)

- [ ] **Step 1: enum 추가**

`prisma/schema.prisma`의 enum 블록들(16행 `enum GlobalRole` 부근) 옆에 추가:

```prisma
enum ChannelNotifLevel {
  MENTIONS
  NONE
}
```

- [ ] **Step 2: 모델 추가**

`prisma/schema.prisma`의 `model UserChannelFavorite`(425행) 바로 아래에 추가:

```prisma
model ChannelNotificationSetting {
  id        String            @id @default(uuid())
  userId    String            @map("user_id")
  channelId String            @map("channel_id")
  level     ChannelNotifLevel @default(MENTIONS)
  createdAt DateTime          @default(now()) @map("created_at")
  updatedAt DateTime          @updatedAt @map("updated_at")

  user    User    @relation(fields: [userId], references: [id], onDelete: Cascade)
  channel Channel @relation(fields: [channelId], references: [id], onDelete: Cascade)

  @@unique([userId, channelId])
  @@index([userId])
  @@map("channel_notification_settings")
}
```

- [ ] **Step 3: 역방향 relation 추가**

`model User`와 `model Channel`에 `UserChannelFavorite` relation이 선언된 줄을 찾아 바로 옆에 한 줄씩 추가:

```prisma
// model User 안:
  channelNotificationSettings ChannelNotificationSetting[]

// model Channel 안:
  channelNotificationSettings ChannelNotificationSetting[]
```

- [ ] **Step 4: Prisma client 생성으로 스키마 검증**

Run: `pnpm prisma generate`
Expected: 에러 없이 생성. `prisma.channelNotificationSetting` 타입이 생긴다.

- [ ] **Step 5: offline 마이그레이션 SQL 생성**

Run:
```bash
pnpm prisma migrate diff \
  --from-schema-datasource prisma/schema.prisma \
  --to-schema-datamodel prisma/schema.prisma \
  --script
```
(또는 `--from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script`. 메모리 `오프라인 Prisma 마이그레이션` 참조.)
생성된 SQL을 `prisma/migrations/<timestamp>_channel_notification_setting/migration.sql`로 저장. enum 생성 + `channel_notification_settings` 테이블 + unique/index + FK가 포함되는지 눈으로 확인.

- [ ] **Step 6: Commit**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(db): 채널 알림 레벨 모델 추가 (적용은 Review Gate)"
```

- [ ] **Step 7: ESCALATION 기록**

`ESCALATION.md`에 마이그레이션 적용 승인 요청 항목 추가(테이블 1개+enum, 데이터 손실 없음, 기본값 MENTIONS).

---

## Task 2: shared DTO 필드

**Files:**
- Modify: `packages/shared/src/contracts/index.ts:35`

- [ ] **Step 1: `ChannelDto`에 필드 추가**

`isFavorited?: boolean;`(35행) 아래에 추가:

```ts
  notifLevel?: 'MENTIONS' | 'NONE';
```

- [ ] **Step 2: shared 빌드/타입 확인**

Run: `pnpm --filter @campfire/shared build`
Expected: 성공.

- [ ] **Step 3: Commit**

```bash
git add packages/shared/src/contracts/index.ts
git commit -m "feat(shared): ChannelDto에 notifLevel 추가"
```

---

## Task 3: 채널 GET에 notifLevel 합류

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts:69-94`

- [ ] **Step 1: 합류 쿼리 추가**

`favoriteByChannel` 맵 정의(76행) 바로 아래에 추가:

```ts
  // 사용자의 채널 알림 레벨 (행 없으면 기본 MENTIONS)
  const notifSettings = channelIds.length > 0
    ? await prisma.channelNotificationSetting.findMany({
        where: { userId: session.user.id, channelId: { in: channelIds } },
        select: { channelId: true, level: true },
      })
    : [];
  const notifByChannel = new Map(notifSettings.map((n) => [n.channelId, n.level]));
```

- [ ] **Step 2: DTO에 필드 추가**

`data` 매핑(78~93행)에서 `isFavorited` 줄 아래에 추가:

```ts
    notifLevel: notifByChannel.get(ch.id) ?? 'MENTIONS',
```

- [ ] **Step 3: 타입 체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 통과.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/app/api/v1/classes/[classId]/channels/route.ts
git commit -m "feat(web): 채널 목록 응답에 notifLevel 합류"
```

---

## Task 4: 레벨 설정 PUT 라우트

**Files:**
- Create: `apps/web/src/app/api/v1/channels/[channelId]/notification/route.ts`
- Test: `apps/web/src/app/api/v1/channels/[channelId]/notification/route.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

`apps/web/src/app/api/v1/channels/[channelId]/notification/route.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    channel: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    channelNotificationSetting: { upsert: vi.fn(), deleteMany: vi.fn() },
  },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { PUT } from '../route';

const ctx = { params: Promise.resolve({ channelId: 'ch1' }) };
const req = (body: unknown) =>
  new Request('http://localhost/api/v1/channels/ch1/notification', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('PUT channel notification level', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
    mockPrisma.channel.findUnique.mockResolvedValue({ id: 'ch1', classId: 'c1' });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ id: 'e1' });
  });

  it('401 미인증', async () => {
    mockAuth.mockResolvedValue(null);
    expect((await PUT(req({ level: 'NONE' }), ctx)).status).toBe(401);
  });

  it('400 잘못된 level', async () => {
    expect((await PUT(req({ level: 'ALL' }), ctx)).status).toBe(400);
  });

  it('403 미수강', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue(null);
    expect((await PUT(req({ level: 'NONE' }), ctx)).status).toBe(403);
  });

  it('NONE → upsert 호출', async () => {
    const res = await PUT(req({ level: 'NONE' }), ctx);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { level: 'NONE' } });
    expect(mockPrisma.channelNotificationSetting.upsert).toHaveBeenCalledOnce();
    expect(mockPrisma.channelNotificationSetting.deleteMany).not.toHaveBeenCalled();
  });

  it('MENTIONS(기본) → 행 삭제', async () => {
    const res = await PUT(req({ level: 'MENTIONS' }), ctx);
    expect(res.status).toBe(200);
    expect(mockPrisma.channelNotificationSetting.deleteMany).toHaveBeenCalledOnce();
    expect(mockPrisma.channelNotificationSetting.upsert).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web test -- notification/route.test`
Expected: FAIL (`../route`가 없어 import 에러).

- [ ] **Step 3: 라우트 구현**

`apps/web/src/app/api/v1/channels/[channelId]/notification/route.ts`:

```ts
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

type RouteContext = { params: Promise<{ channelId: string }> };

const BodySchema = z.object({ level: z.enum(['MENTIONS', 'NONE']) });

/**
 * 채널 알림 레벨 설정.
 * - NONE → upsert(끄기). MENTIONS(기본) → 행 삭제(행 없음 = 기본값).
 * - 응답: { data: { level } }
 */
export const PUT = withErrorHandler(async (req: Request, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const userId = session.user.id;
  const { channelId } = await ctx.params;

  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'Invalid level' } }, { status: 400 });
  }
  const { level } = parsed.data;

  const channel = await prisma.channel.findUnique({ where: { id: channelId } });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId, classId: channel.classId } },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }

  if (level === 'NONE') {
    await prisma.channelNotificationSetting.upsert({
      where: { userId_channelId: { userId, channelId } },
      create: { userId, channelId, level: 'NONE' },
      update: { level: 'NONE' },
    });
  } else {
    // 기본값이므로 행을 남길 필요 없음
    await prisma.channelNotificationSetting.deleteMany({ where: { userId, channelId } });
  }

  return NextResponse.json({ data: { level } });
});
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web test -- notification/route.test`
Expected: PASS (5/5).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/app/api/v1/channels/[channelId]/notification
git commit -m "feat(web): 채널 알림 레벨 설정 PUT 라우트"
```

---

## Task 5: 푸시 백엔드 NONE 수신자 제외

**Files:**
- Create: `apps/api/src/lib/push/mute-filter.ts`
- Test: `apps/api/src/lib/push/mute-filter.test.ts`
- Modify: `apps/api/src/socket/chat-handler.ts:366-401`

- [ ] **Step 1: 순수 필터 실패 테스트 작성**

`apps/api/src/lib/push/mute-filter.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { excludeMutedRecipients } from './mute-filter.js';

describe('excludeMutedRecipients', () => {
  it('음소거 수신자를 제외한다', () => {
    expect(excludeMutedRecipients(['a', 'b', 'c'], new Set(['b']))).toEqual(['a', 'c']);
  });
  it('음소거 없으면 원본 유지(순서 보존)', () => {
    expect(excludeMutedRecipients(['a', 'b'], new Set())).toEqual(['a', 'b']);
  });
  it('전원 음소거면 빈 배열', () => {
    expect(excludeMutedRecipients(['a', 'b'], new Set(['a', 'b']))).toEqual([]);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/api test -- mute-filter`
Expected: FAIL (모듈 없음).

- [ ] **Step 3: 순수 필터 구현**

`apps/api/src/lib/push/mute-filter.ts`:

```ts
/** 채널 알림 NONE(끄기) 수신자를 푸시 대상에서 제외. 순서 보존. */
export function excludeMutedRecipients(recipientIds: string[], mutedUserIds: Set<string>): string[] {
  if (mutedUserIds.size === 0) return recipientIds;
  return recipientIds.filter((id) => !mutedUserIds.has(id));
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/api test -- mute-filter`
Expected: PASS (3/3).

- [ ] **Step 5: chat-handler에 음소거 조회+필터 배선**

`apps/api/src/socket/chat-handler.ts` 상단 import에 추가:

```ts
import { excludeMutedRecipients } from '../lib/push/mute-filter.js';
```

`finalPushIds` 정의(377행) 바로 아래, `if (finalPushIds.length > 0)`(378행) **앞에** 삽입:

```ts
      // 이 채널을 '끄기(NONE)'로 설정한 수신자는 푸시 제외 (차단 필터와 동일하게 단일 쿼리)
      const mutedRows = finalPushIds.length
        ? await prisma.channelNotificationSetting.findMany({
            where: { channelId: parsed.data.channelId, userId: { in: finalPushIds }, level: 'NONE' },
            select: { userId: true },
          })
        : [];
      const notifyPushIds = excludeMutedRecipients(finalPushIds, new Set(mutedRows.map((r) => r.userId)));
```

그런 다음 378~401행의 `if (finalPushIds.length > 0)`와 그 안의 `sendPushToUsers(finalPushIds, ...)`를 `notifyPushIds`로 교체:

```ts
      if (notifyPushIds.length > 0) {
        void (async () => {
          const unread = await prisma.notification.groupBy({
            by: ['userId'],
            where: { userId: { in: notifyPushIds }, isRead: false },
            _count: { _all: true },
          });
          const badgeByUser = new Map(unread.map((u) => [u.userId, u._count._all]));
          await sendPushToUsers(
            notifyPushIds,
            buildPushPayload({
              userName: socket.user.name,
              content: message.content,
              channelId: parsed.data.channelId,
              classId: channel.classId,
              isDirectMessage: channel.type === 'DM',
            }),
            badgeByUser,
          );
        })().catch((e) => console.error('[push] send 실패', e));
      }
```

> 주의: 인앱 알림 fanout(`Notification` 생성)은 위쪽 그대로 둔다 — 사이드바 뱃지/안읽음 유지. 여기서는 **푸시 발송만** 억제.

- [ ] **Step 6: 타입 체크**

Run: `pnpm --filter @campfire/api typecheck`
Expected: 통과.

- [ ] **Step 7: Commit**

```bash
git add apps/api/src/lib/push/mute-filter.ts apps/api/src/lib/push/mute-filter.test.ts apps/api/src/socket/chat-handler.ts
git commit -m "feat(api): 알림 끄기 채널 수신자를 푸시에서 제외"
```

---

## Task 6: 클라이언트 서버 백드 음소거 셋

**Files:**
- Modify: `apps/web/src/lib/notification-settings.ts`
- Create: `apps/web/src/lib/notification-settings.test.ts`

`isChannelMuted`/`toggleMuteChannel`/`isSoundEnabled`/`toggleSound` **시그니처를 유지**하고, muted 소스만 localStorage → 인메모리 셋(서버 백드)으로 교체한다. `hydrateMutedChannels`를 추가한다.

- [ ] **Step 1: 실패 테스트 작성**

`apps/web/src/lib/notification-settings.test.ts`:

```ts
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  isChannelMuted, toggleMuteChannel, hydrateMutedChannels, _resetMutedForTests,
} from './notification-settings';

describe('notification-settings muted set (server-backed)', () => {
  beforeEach(() => {
    _resetMutedForTests();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
  });

  it('hydrate: NONE 채널만 음소거로 적재', () => {
    hydrateMutedChannels([
      { id: 'a', notifLevel: 'NONE' },
      { id: 'b', notifLevel: 'MENTIONS' },
      { id: 'c' },
    ]);
    expect(isChannelMuted('a')).toBe(true);
    expect(isChannelMuted('b')).toBe(false);
    expect(isChannelMuted('c')).toBe(false);
  });

  it('toggle: 낙관적으로 셋 갱신 + PUT 호출', () => {
    expect(toggleMuteChannel('x')).toBe(true);
    expect(isChannelMuted('x')).toBe(true);
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/channels/x/notification',
      expect.objectContaining({ method: 'PUT' }),
    );
    expect(toggleMuteChannel('x')).toBe(false);
    expect(isChannelMuted('x')).toBe(false);
  });

  it('hydrate가 mute-changed 이벤트를 발생', () => {
    const spy = vi.fn();
    window.addEventListener('campfire:mute-changed', spy);
    hydrateMutedChannels([{ id: 'a', notifLevel: 'NONE' }]);
    expect(spy).toHaveBeenCalled();
    window.removeEventListener('campfire:mute-changed', spy);
  });

  it('마이그레이션: 기존 localStorage 음소거를 서버로 PUT 후 키 제거', () => {
    localStorage.setItem('campfire:muted-channels', JSON.stringify(['old1', 'old2']));
    hydrateMutedChannels([{ id: 'old1', notifLevel: 'MENTIONS' }]);
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/channels/old1/notification',
      expect.objectContaining({ method: 'PUT' }),
    );
    expect(isChannelMuted('old1')).toBe(true);
    expect(localStorage.getItem('campfire:muted-channels')).toBeNull();
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test -- notification-settings.test`
Expected: FAIL (`hydrateMutedChannels`/`_resetMutedForTests` 없음).

- [ ] **Step 3: 구현 교체**

`apps/web/src/lib/notification-settings.ts` 전체를 아래로 교체:

```ts
'use client';

import { safeLocalStorage } from '@/lib/storage';

const LEGACY_MUTED_KEY = 'campfire:muted-channels';
const SOUND_KEY = 'campfire:sound-enabled';

// 음소거(NONE) 채널 인메모리 셋 — 서버 채널 목록(notifLevel)에서 hydrate.
const mutedChannels = new Set<string>();
let migrated = false;

function emitChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('campfire:mute-changed'));
}

function putLevel(channelId: string, level: 'MENTIONS' | 'NONE'): void {
  // fire-and-forget — 낙관적 갱신이 이미 끝났고, 실패해도 다음 hydrate가 서버 진실로 정정.
  void fetch(`/api/v1/channels/${channelId}/notification`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ level }),
  }).catch(() => {});
}

/** 서버 채널 목록으로 음소거 셋 초기화. NONE 채널만 음소거. 최초 1회 localStorage 음소거를 서버로 이관. */
export function hydrateMutedChannels(channels: Array<{ id: string; notifLevel?: 'MENTIONS' | 'NONE' }>): void {
  mutedChannels.clear();
  for (const ch of channels) {
    if (ch.notifLevel === 'NONE') mutedChannels.add(ch.id);
  }

  if (!migrated) {
    migrated = true;
    const raw = safeLocalStorage.getItem(LEGACY_MUTED_KEY);
    if (raw) {
      try {
        const ids = JSON.parse(raw) as string[];
        for (const id of ids) {
          if (!mutedChannels.has(id)) {
            mutedChannels.add(id);
            putLevel(id, 'NONE');
          }
        }
      } catch {
        // 손상된 값 무시
      }
      safeLocalStorage.removeItem(LEGACY_MUTED_KEY);
    }
  }

  emitChanged();
}

/** 채널이 음소거(NONE)인지 — 동기 조회. */
export function isChannelMuted(channelId: string): boolean {
  return mutedChannels.has(channelId);
}

/** 음소거 토글 — 낙관적 셋 갱신 + 서버 PUT + 이벤트. 새 음소거 상태 반환. */
export function toggleMuteChannel(channelId: string): boolean {
  const next = !mutedChannels.has(channelId);
  if (next) mutedChannels.add(channelId);
  else mutedChannels.delete(channelId);
  putLevel(channelId, next ? 'NONE' : 'MENTIONS');
  emitChanged();
  return next;
}

/** 테스트 전용 — 인메모리 상태 초기화. */
export function _resetMutedForTests(): void {
  mutedChannels.clear();
  migrated = false;
}

/** 전역 알림 소리 활성화 여부 */
export function isSoundEnabled(): boolean {
  return safeLocalStorage.getItem(SOUND_KEY) !== 'false';
}

/** 전역 알림 소리 토글 */
export function toggleSound(): boolean {
  const enabled = !isSoundEnabled();
  safeLocalStorage.setItem(SOUND_KEY, String(enabled));
  return enabled;
}
```

> 제거됨: `getMutedChannels`. 외부 사용처는 `isChannelMuted`/`toggleMuteChannel`/`isSoundEnabled`뿐이며(ChatPanel·useMessages·useThreadReplyNotifications·ChatSidebar), `getMutedChannels`는 이 파일 내부에서만 쓰였다. 다른 파일에서 import하지 않으므로 안전하게 제거. 혹시 빌드에서 미사용 import 에러가 나면 해당 파일의 import만 정리.

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test -- notification-settings.test`
Expected: PASS (4/4).

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/lib/notification-settings.ts apps/web/src/lib/notification-settings.test.ts
git commit -m "feat(web): 채널 음소거를 서버 백드 인메모리 셋으로 교체"
```

---

## Task 7: 데스크톱 알림 게이팅 + 채널 hydrate

**Files:**
- Modify: `apps/web/src/lib/mention-toast.ts:48-58`
- Modify: `apps/web/src/lib/mention-toast.test.ts`
- Modify: `apps/web/src/components/layout/AppShell.tsx`

- [ ] **Step 1: 실패 테스트 추가**

`apps/web/src/lib/mention-toast.test.ts`의 `describe('shouldNotifyMention', ...)` 안에 추가:

```ts
  it('음소거 채널이면 멘션이어도 false', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['me'] },
      currentUserId: 'me', activeChannelId: 'other', isDnd: false, isMuted: true,
    })).toBe(false);
  });

  it('isMuted 미지정이면 기존 동작(멘션 true)', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['me'] },
      currentUserId: 'me', activeChannelId: 'other', isDnd: false,
    })).toBe(true);
  });
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test -- mention-toast.test`
Expected: FAIL (음소거 케이스가 true 반환).

- [ ] **Step 3: `shouldNotifyMention`에 `isMuted` 추가**

`apps/web/src/lib/mention-toast.ts`의 `ShouldNotifyParams` 인터페이스에 `isMuted?: boolean;` 추가하고, 함수 시그니처/본문 수정:

```ts
export function shouldNotifyMention({
  payload,
  currentUserId,
  activeChannelId,
  isDnd,
  isActivelyViewing = false,
  isMuted = false,
}: ShouldNotifyParams): boolean {
  if (isDnd) return false;
  if (isMuted) return false;
  if (isActivelyViewing && payload.channelId === activeChannelId) return false;
  return isMentionForUser(payload, currentUserId);
}
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test -- mention-toast.test`
Expected: PASS.

- [ ] **Step 5: AppShell — 데스크톱 게이팅에 음소거 전달**

`apps/web/src/components/layout/AppShell.tsx` 상단 import에서 기존 `notification-settings` import에 `isChannelMuted`, `hydrateMutedChannels`가 포함되도록 추가(이미 일부 import 중이면 합치기):

```ts
import { isChannelMuted, hydrateMutedChannels } from '@/lib/notification-settings';
```

`handleNotification`의 기존 `shouldNotifyMention({ ... })` 호출(약 297행)은 **그대로 두고, 객체 안에 한 줄만 추가**한다. `isActivelyViewing,` 줄 다음에:

```ts
        isMuted: isChannelMuted(payload.channelId),
```

(전체 호출을 재작성하지 말 것 — 기존 payload/인자 구조를 보존하고 `isMuted` 한 줄만 삽입.)

- [ ] **Step 6: AppShell — 채널 hydrate**

`channels` 상태(77행) 변화 시 음소거 셋을 hydrate. `channelsRef.current = channels;`(250행) 부근, 컴포넌트 본문의 다른 useEffect들 근처에 추가:

```ts
  useEffect(() => {
    hydrateMutedChannels(channels);
  }, [channels]);
```

- [ ] **Step 7: 타입 체크 + 테스트**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test -- mention-toast.test`
Expected: 통과.

- [ ] **Step 8: Commit**

```bash
git add apps/web/src/lib/mention-toast.ts apps/web/src/lib/mention-toast.test.ts apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(web): 음소거 채널 데스크톱 알림 억제 + 채널 hydrate"
```

---

## Task 8: ChatPanel이 음소거 변경을 즉시 반영

현재 `ChatPanel`은 `channelId` 변경 시에만 `isChannelMuted`를 재조회한다(154행). hydrate(서버 로드)나 다른 곳의 토글이 열린 채널에 즉시 반영되도록 `campfire:mute-changed`를 구독한다(`ChatSidebar`가 이미 쓰는 패턴, 871행).

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx:152-155`

- [ ] **Step 1: mute-changed 구독 추가**

`ChatPanel.tsx`의 "채널 변경 시 음소거 상태 로드" useEffect(152~155행)를 아래로 교체:

```tsx
  // 채널 변경 + 음소거 변경(hydrate/다른 곳 토글) 시 음소거 상태 동기화
  useEffect(() => {
    const sync = () => { if (channelId) setIsMuted(isChannelMuted(channelId)); };
    sync();
    window.addEventListener('campfire:mute-changed', sync);
    return () => window.removeEventListener('campfire:mute-changed', sync);
  }, [channelId]);
```

- [ ] **Step 2: 타입 체크**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 통과.

- [ ] **Step 3: Commit**

```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "feat(web): ChatPanel 음소거 상태를 mute-changed로 동기화"
```

---

## Task 9: 전체 검증

- [ ] **Step 1: 전체 verify**

Run: `pnpm verify`
Expected: lint + typecheck + test 모두 exit 0.

- [ ] **Step 2: 회귀 수동 점검 체크리스트(코드 리뷰)**

- 미음소거(MENTIONS) 채널: 데스크톱/푸시/소리 동작이 변경 전과 동일한지(기본값 경로 불변) 확인.
- `NONE` 채널: 멘션이어도 데스크톱 알림·푸시 없음, 소리 없음, **사이드바 멘션 뱃지는 유지**.
- 안읽음/markAsRead/뱃지 카운팅 코드 미변경 확인.

- [ ] **Step 3: 빌드**

Run: `pnpm build`
Expected: 성공.

---

## 실행 후 배포 메모

- Prisma 마이그레이션은 **Review Gate** — 오너 승인 후 운영 적용(Task 1 Step 7의 ESCALATION 항목). 적용 전에는 `channelNotificationSetting` 쿼리가 런타임에서 실패하므로, **마이그레이션 적용 → 코드 배포 순서**를 지킨다(또는 동시).
- 배포 후 첫 클라 로드에서 기존 localStorage 음소거가 서버로 1회 이관된다.
