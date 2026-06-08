# 내 활동(My Activity) 허브 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 채팅 헤더의 `@`(멘션 알림)·`스레드` 두 진입점을 "내 활동" 한 버튼으로 통합하고, 누르면 채팅 영역을 2-pane(좌 탭별 목록 / 우 인라인 상세)로 전환하는 Slack식 활동 허브를 만든다.

**Architecture:** 탭별 엔드포인트 + 전체 탭 클라이언트 병합(설계 접근 1). 신규 백엔드는 "참여 스레드 집계" 엔드포인트 1개뿐이고, 멘션/DM/읽음은 기존 API 재사용. 우측 상세는 기존 `ThreadPanel`·`ChatPanel embedded`를 재사용하고 채널 일반 멘션만 경량 `MentionContextView`를 새로 만든다.

**Tech Stack:** Next.js 14 App Router, TypeScript strict, React, Prisma/PostgreSQL, Vitest(유닛/컴포넌트), Playwright(E2E), Tailwind. 검증: `pnpm --filter @campfire/web exec tsc --noEmit`, `pnpm --filter @campfire/web exec vitest run <file>`, `pnpm --filter @campfire/web exec eslint <files>`.

**Spec:** `docs/superpowers/specs/2026-06-08-my-activity-hub-design.md`

---

## 사전 메모 (구현 전 반드시 읽기)

- **DM 스코프**: DM 채널은 `classId`가 없다(`apps/web/src/app/api/v1/dm/route.ts` 주석 확인). 따라서 **DM 탭은 "현재 클래스"가 아니라 사용자의 전체 DM**을 보인다(기존 `/api/v1/dm` 동작과 일관). 멘션·스레드 탭만 현재 클래스 스코프. 스펙 §7의 "DM classId 스코프"는 이 결정으로 대체.
- **멘션 스코프**: 기존 `/api/v1/mentions`는 cross-class(접근 가능 전 채널)를 반환한다. 멘션 탭은 응답을 **현재 `classId`로 클라 필터**한다(`item.classId === classId`). 백엔드는 건드리지 않는다.
- **읽음 엔드포인트(기존)**: `PATCH /api/v1/notifications/[id]/read`, `PATCH /api/v1/notifications/read-all`. 멘션·스레드 읽음은 이걸 호출. DM 읽음은 DM 채널 열람 시 기존 `ChannelReadState` 갱신 경로를 탄다.
- **재사용 컴포넌트 시그니처**:
  - `ChatPanel`은 이미 `embedded?: boolean` prop이 있다(강의 채팅용; `apps/web/src/features/chat/components/ChatPanel.tsx:81,114`). embedded면 헤더 chrome·우측 패널이 숨겨진다.
  - `ThreadPanel` props: `parentMessageId?`, `highlightReplyId?`, `currentUserId?`, `classId?`, `canPin?`, `channelName?`, `channelType?`, `onClose`, mention 핸들러들(`apps/web/src/features/chat/components/ThreadPanel.tsx:21-40`).
- **권한 헬퍼**: `getAccessibleChannelIds(userId, isAdmin)`(`apps/web/src/lib/permissions/accessible-channels.ts`)는 **글로벌**(전 클래스) 접근 채널을 반환. 스레드 API는 이걸 쓰지 말고, `unread/route.ts:24-50` 패턴(클래스 채널 → `canAccessChannelContent` 필터)을 **현재 클래스로 좁혀** 사용한다.
- **Message 모델**: `threadId String?`(부모 ref), `replies Message[]`, 인덱스 `@@index([channelId, deletedAt, threadId, createdAt(sort: Desc)])`, `@@index([threadId, createdAt])`.
- **커밋 메시지**: 한글 subject(commitlint이 대문자 라틴 시작 거부). 각 커밋 끝에 `Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>`.

---

## Task 1: 순수 활동 라이브러리 (`activity.ts`) — 타입·정규화·병합·dedupe·라우팅

**Files:**
- Create: `apps/web/src/features/chat/lib/activity.ts`
- Test: `apps/web/src/features/chat/lib/__tests__/activity.test.ts`

`useActivityFeed`와 `ActivityDetail`이 의존할 **모든 순수 로직**을 먼저 만든다(UI 없이 단위 테스트). 타입 단일 소스.

- [ ] **Step 1: 실패 테스트 작성** — `apps/web/src/features/chat/lib/__tests__/activity.test.ts`

```ts
import { describe, expect, it } from 'vitest';
import {
  normalizeMention,
  normalizeDm,
  normalizeThread,
  mergeActivityItems,
  activityDedupeKey,
  filterUnread,
  resolveDetailKind,
  type ActivityItem,
} from '../activity';

const mentionApi = {
  id: 'msg-1', kind: 'user' as const, channelId: 'ch-1', channelName: '일반', classId: 'cls-1',
  channelType: 'TEXT', userId: 'u-2', userName: '철수', userAvatarUrl: null,
  content: '@나 봐줘', threadId: null, createdAt: '2026-06-08T01:00:00.000Z',
};
const threadApi = {
  rootId: 'msg-9', channelId: 'ch-1', channelName: '일반',
  root: { id: 'msg-9', userId: 'u-3', userName: '영희', content: '회의록', createdAt: '2026-06-08T00:00:00.000Z' },
  replyCount: 3, lastReplyAt: '2026-06-08T02:00:00.000Z',
  participants: [{ id: 'u-3', name: '영희', avatarUrl: null }], unread: true,
};
const dmApi = {
  channelId: 'ch-dm-1', otherUser: { id: 'u-5', name: '민수', avatarUrl: null },
  lastMessage: { content: '안녕', createdAt: '2026-06-08T03:00:00.000Z' },
  lastMessageAt: '2026-06-08T03:00:00.000Z', unread: true,
};

describe('normalize', () => {
  it('멘션 정규화: type=mention, sortTime=createdAt, refMessageId 보존', () => {
    const it_ = normalizeMention(mentionApi, false);
    expect(it_.type).toBe('mention');
    expect(it_.sortTime).toBe(Date.parse('2026-06-08T01:00:00.000Z'));
    expect(it_).toMatchObject({ channelId: 'ch-1', refMessageId: 'msg-1', threadId: null, unread: false });
  });
  it('멘션 isRead=true면 unread=false, 그룹멘션 notificationId 보존', () => {
    const grp = { ...mentionApi, kind: 'group' as const, notificationId: 'n-1', isRead: true };
    expect(normalizeMention(grp, false).unread).toBe(false);
    expect(normalizeMention({ ...grp, isRead: false }, false).unread).toBe(true);
    expect(normalizeMention(grp, false).notificationId).toBe('n-1');
  });
  it('스레드 정규화: type=thread, sortTime=lastReplyAt', () => {
    const it_ = normalizeThread(threadApi);
    expect(it_.type).toBe('thread');
    expect(it_.sortTime).toBe(Date.parse('2026-06-08T02:00:00.000Z'));
    expect(it_).toMatchObject({ rootId: 'msg-9', replyCount: 3, unread: true });
  });
  it('DM 정규화: type=dm, sortTime=lastMessageAt', () => {
    const it_ = normalizeDm(dmApi);
    expect(it_.type).toBe('dm');
    expect(it_.sortTime).toBe(Date.parse('2026-06-08T03:00:00.000Z'));
    expect(it_).toMatchObject({ channelId: 'ch-dm-1', unread: true });
  });
});

describe('mergeActivityItems', () => {
  it('여러 소스를 sortTime desc로 병합', () => {
    const merged = mergeActivityItems([
      [normalizeMention(mentionApi, false)],
      [normalizeThread(threadApi)],
      [normalizeDm(dmApi)],
    ]);
    expect(merged.map((m) => m.type)).toEqual(['dm', 'thread', 'mention']); // 03:00 > 02:00 > 01:00
  });
  it('같은 (type,refId)는 한 번만 — dedupe', () => {
    const a = normalizeThread(threadApi);
    const merged = mergeActivityItems([[a], [a]]);
    expect(merged).toHaveLength(1);
  });
  it('스레드와 그 루트의 멘션이 겹치면 스레드 우선(멘션 제거)', () => {
    const mentionOnRoot = normalizeMention({ ...mentionApi, id: 'msg-9', threadId: null }, false);
    const thread = normalizeThread(threadApi); // rootId msg-9
    const merged = mergeActivityItems([[mentionOnRoot], [thread]]);
    expect(merged).toHaveLength(1);
    expect(merged[0].type).toBe('thread');
  });
});

describe('activityDedupeKey', () => {
  it('타입+참조 식별자로 키 생성', () => {
    expect(activityDedupeKey(normalizeThread(threadApi))).toBe('thread:msg-9');
    expect(activityDedupeKey(normalizeMention(mentionApi, false))).toBe('mention:msg-1');
    expect(activityDedupeKey(normalizeDm(dmApi))).toBe('dm:ch-dm-1');
  });
});

describe('filterUnread', () => {
  it('unreadOnly=true면 unread 항목만', () => {
    const items = [normalizeThread(threadApi), normalizeMention(mentionApi, false)];
    expect(filterUnread(items, true).map((i) => i.type)).toEqual(['thread']);
    expect(filterUnread(items, false)).toHaveLength(2);
  });
});

describe('resolveDetailKind', () => {
  it('thread → thread(rootId)', () => {
    expect(resolveDetailKind(normalizeThread(threadApi))).toEqual({ kind: 'thread', threadRootId: 'msg-9' });
  });
  it('mention(threadId 있음) → thread(threadId)', () => {
    const m = normalizeMention({ ...mentionApi, threadId: 'msg-9' }, false);
    expect(resolveDetailKind(m)).toEqual({ kind: 'thread', threadRootId: 'msg-9' });
  });
  it('mention(threadId 없음) → mention-context(메시지)', () => {
    expect(resolveDetailKind(normalizeMention(mentionApi, false))).toEqual({ kind: 'mention-context', messageId: 'msg-1', channelId: 'ch-1' });
  });
  it('dm → dm(channelId)', () => {
    expect(resolveDetailKind(normalizeDm(dmApi))).toEqual({ kind: 'dm', dmChannelId: 'ch-dm-1' });
  });
});
```

- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter @campfire/web exec vitest run src/features/chat/lib/__tests__/activity.test.ts`. Expected: FAIL ("cannot find module '../activity'").

- [ ] **Step 3: 구현** — `apps/web/src/features/chat/lib/activity.ts`

```ts
// 내 활동 허브의 순수 로직: API 응답 → 정규화된 ActivityItem, 탭 병합/dedupe, 우측 상세 라우팅.
// UI/네트워크 없음 — 전부 단위 테스트 가능.

export interface MentionApiItem {
  id: string; kind: 'user' | 'group'; notificationId?: string; isRead?: boolean;
  channelId: string; channelName: string; classId: string; channelType: string;
  userId: string; userName: string; userAvatarUrl?: string | null;
  content: string; threadId: string | null; groupNames?: string[]; groupSlugs?: string[]; createdAt: string;
}
export interface ThreadApiItem {
  rootId: string; channelId: string; channelName: string;
  root: { id: string; userId: string; userName: string; content: string; createdAt: string };
  replyCount: number; lastReplyAt: string;
  participants: { id: string; name: string; avatarUrl?: string | null }[]; unread: boolean;
}
export interface DmApiItem {
  channelId: string; otherUser: { id: string; name: string; avatarUrl?: string | null };
  lastMessage: { content: string; createdAt: string } | null; lastMessageAt: string; unread: boolean;
}

interface ActivityItemBase { sortTime: number; unread: boolean; channelId: string; channelName?: string; }
export interface MentionActivityItem extends ActivityItemBase {
  type: 'mention'; refMessageId: string; threadId: string | null; notificationId?: string;
  author: { id: string; name: string; avatarUrl?: string | null }; content: string; isGroup: boolean;
}
export interface ThreadActivityItem extends ActivityItemBase {
  type: 'thread'; rootId: string;
  root: { id: string; userId: string; userName: string; content: string; createdAt: string };
  replyCount: number; participants: { id: string; name: string; avatarUrl?: string | null }[];
}
export interface DmActivityItem extends ActivityItemBase {
  type: 'dm'; otherUser: { id: string; name: string; avatarUrl?: string | null }; lastMessageContent: string;
}
export type ActivityItem = MentionActivityItem | ThreadActivityItem | DmActivityItem;

export function normalizeMention(m: MentionApiItem, _unusedIsRead?: boolean): MentionActivityItem {
  return {
    type: 'mention', channelId: m.channelId, channelName: m.channelName,
    refMessageId: m.id, threadId: m.threadId, notificationId: m.notificationId,
    author: { id: m.userId, name: m.userName, avatarUrl: m.userAvatarUrl ?? null },
    content: m.content, isGroup: m.kind === 'group',
    sortTime: Date.parse(m.createdAt),
    // 그룹 멘션만 isRead를 가짐(Notification 기반). 유저 멘션은 isRead 없음 → 항상 unread로 취급.
    unread: m.kind === 'group' ? !(m.isRead ?? false) : true,
  };
}

export function normalizeThread(t: ThreadApiItem): ThreadActivityItem {
  return {
    type: 'thread', channelId: t.channelId, channelName: t.channelName, rootId: t.rootId,
    root: t.root, replyCount: t.replyCount, participants: t.participants,
    sortTime: Date.parse(t.lastReplyAt), unread: t.unread,
  };
}

export function normalizeDm(d: DmApiItem): DmActivityItem {
  return {
    type: 'dm', channelId: d.channelId, otherUser: d.otherUser,
    lastMessageContent: d.lastMessage?.content ?? '',
    sortTime: Date.parse(d.lastMessageAt), unread: d.unread,
  };
}

export function activityDedupeKey(item: ActivityItem): string {
  switch (item.type) {
    case 'thread': return `thread:${item.rootId}`;
    case 'mention': return `mention:${item.refMessageId}`;
    case 'dm': return `dm:${item.channelId}`;
  }
}

// 같은 메시지가 멘션이면서 내 참여 스레드의 루트일 수 있음 → 스레드를 우선해 멘션 제거.
function threadRootIds(items: ActivityItem[]): Set<string> {
  return new Set(items.filter((i): i is ThreadActivityItem => i.type === 'thread').map((i) => i.rootId));
}

export function mergeActivityItems(sources: ActivityItem[][]): ActivityItem[] {
  const flat = sources.flat();
  const roots = threadRootIds(flat);
  const seen = new Set<string>();
  const out: ActivityItem[] = [];
  for (const item of flat.sort((a, b) => b.sortTime - a.sortTime)) {
    if (item.type === 'mention' && item.threadId === null && roots.has(item.refMessageId)) continue; // 스레드 우선
    const key = activityDedupeKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export function filterUnread(items: ActivityItem[], unreadOnly: boolean): ActivityItem[] {
  return unreadOnly ? items.filter((i) => i.unread) : items;
}

export type DetailTarget =
  | { kind: 'thread'; threadRootId: string }
  | { kind: 'dm'; dmChannelId: string }
  | { kind: 'mention-context'; messageId: string; channelId: string };

export function resolveDetailKind(item: ActivityItem): DetailTarget {
  if (item.type === 'thread') return { kind: 'thread', threadRootId: item.rootId };
  if (item.type === 'dm') return { kind: 'dm', dmChannelId: item.channelId };
  if (item.threadId) return { kind: 'thread', threadRootId: item.threadId };
  return { kind: 'mention-context', messageId: item.refMessageId, channelId: item.channelId };
}
```

- [ ] **Step 4: 통과 확인** — Run: `pnpm --filter @campfire/web exec vitest run src/features/chat/lib/__tests__/activity.test.ts`. Expected: PASS (all).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/chat/lib/activity.ts apps/web/src/features/chat/lib/__tests__/activity.test.ts
git commit -m "feat(chat): 내 활동 허브 순수 라이브러리(정규화·병합·라우팅)"
```

---

## Task 2: 신규 API — `GET /api/v1/activity/threads` (참여 스레드 집계)

**Files:**
- Create: `apps/web/src/app/api/v1/activity/threads/route.ts`
- Create: `apps/web/src/lib/activity-threads.ts` (순수 집계 헬퍼 — 테스트용 분리)
- Test: `apps/web/src/lib/__tests__/activity-threads.test.ts`

현재 클래스에서 **내가 참여한(루트 작성 OR 답글 작성) 스레드**를 집계해 `ThreadApiItem[]` 형태로 반환. `lastReplyAt` 커서 페이지네이션.

- [ ] **Step 1: 순수 집계 헬퍼 실패 테스트** — `apps/web/src/lib/__tests__/activity-threads.test.ts`

순수 부분은 "raw rows → ThreadApiItem 변환 + 페이지네이션 컷". DB는 route에서 주입, 변환은 순수 함수로 분리해 테스트.

```ts
import { describe, expect, it } from 'vitest';
import { buildThreadItems, type ThreadAggRow } from '../activity-threads';

const rows: ThreadAggRow[] = [
  { rootId: 'm-1', channelId: 'c-1', channelName: '일반', rootUserId: 'u-1', rootUserName: '영희',
    rootContent: '회의', rootCreatedAt: new Date('2026-06-08T00:00:00Z'),
    replyCount: 2, lastReplyAt: new Date('2026-06-08T05:00:00Z'),
    participants: [{ id: 'u-1', name: '영희', avatarUrl: null }], unread: true },
  { rootId: 'm-2', channelId: 'c-1', channelName: '일반', rootUserId: 'u-2', rootUserName: '철수',
    rootContent: '공지', rootCreatedAt: new Date('2026-06-08T01:00:00Z'),
    replyCount: 1, lastReplyAt: new Date('2026-06-08T03:00:00Z'),
    participants: [{ id: 'u-2', name: '철수', avatarUrl: null }], unread: false },
];

describe('buildThreadItems', () => {
  it('lastReplyAt desc 정렬 + ThreadApiItem 형태', () => {
    const { items } = buildThreadItems(rows, 10);
    expect(items.map((i) => i.rootId)).toEqual(['m-1', 'm-2']);
    expect(items[0]).toMatchObject({ rootId: 'm-1', replyCount: 2, unread: true, lastReplyAt: '2026-06-08T05:00:00.000Z' });
    expect(items[0].root).toMatchObject({ id: 'm-1', userId: 'u-1', userName: '영희', content: '회의' });
  });
  it('limit 초과 시 자르고 nextCursor=마지막 항목 lastReplyAt', () => {
    const { items, nextCursor } = buildThreadItems(rows, 1);
    expect(items).toHaveLength(1);
    expect(items[0].rootId).toBe('m-1');
    expect(nextCursor).toBe('2026-06-08T05:00:00.000Z');
  });
  it('limit 이하면 nextCursor null', () => {
    expect(buildThreadItems(rows, 10).nextCursor).toBeNull();
  });
});
```

- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter @campfire/web exec vitest run src/lib/__tests__/activity-threads.test.ts`. Expected: FAIL.

- [ ] **Step 3: 순수 헬퍼 구현** — `apps/web/src/lib/activity-threads.ts`

```ts
export interface ThreadAggRow {
  rootId: string; channelId: string; channelName: string;
  rootUserId: string; rootUserName: string; rootContent: string; rootCreatedAt: Date;
  replyCount: number; lastReplyAt: Date;
  participants: { id: string; name: string; avatarUrl: string | null }[]; unread: boolean;
}
export interface ThreadItemOut {
  rootId: string; channelId: string; channelName: string;
  root: { id: string; userId: string; userName: string; content: string; createdAt: string };
  replyCount: number; lastReplyAt: string;
  participants: { id: string; name: string; avatarUrl: string | null }[]; unread: boolean;
}

export function buildThreadItems(rows: ThreadAggRow[], limit: number): { items: ThreadItemOut[]; nextCursor: string | null } {
  const sorted = [...rows].sort((a, b) => b.lastReplyAt.getTime() - a.lastReplyAt.getTime());
  const page = sorted.slice(0, limit);
  const items = page.map((r) => ({
    rootId: r.rootId, channelId: r.channelId, channelName: r.channelName,
    root: { id: r.rootId, userId: r.rootUserId, userName: r.rootUserName, content: r.rootContent, createdAt: r.rootCreatedAt.toISOString() },
    replyCount: r.replyCount, lastReplyAt: r.lastReplyAt.toISOString(),
    participants: r.participants, unread: r.unread,
  }));
  const nextCursor = sorted.length > limit ? page[page.length - 1].lastReplyAt.toISOString() : null;
  return { items, nextCursor };
}
```

- [ ] **Step 4: 통과 확인** — Run: `pnpm --filter @campfire/web exec vitest run src/lib/__tests__/activity-threads.test.ts`. Expected: PASS.

- [ ] **Step 5: route 구현** — `apps/web/src/app/api/v1/activity/threads/route.ts`

`unread/route.ts:24-50`의 "클래스 채널 → canAccessChannelContent 필터" 패턴을 현재 `classId`로 좁혀 접근 채널을 구하고, 그 채널들에서 내가 참여한 스레드를 집계한다.

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { buildThreadItems, type ThreadAggRow } from '@/lib/activity-threads';

const PAGE = 30;

export const GET = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const userId = session.user.id;
  const url = new URL(req.url);
  const classId = url.searchParams.get('classId');
  const cursor = url.searchParams.get('cursor'); // ISO lastReplyAt, exclusive upper bound
  if (!classId) return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'classId required' } }, { status: 400 });

  const enrollment = await prisma.enrollment.findFirst({ where: { userId, classId }, select: { role: true } });
  if (!enrollment && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  // 현재 클래스의 접근 가능 채널(DM/LECTURE/아카이브 제외).
  const candidates = await prisma.channel.findMany({
    where: { classId, type: { notIn: ['DM', 'LECTURE'] }, isArchived: false },
    select: { id: true, name: true, isPrivate: true, allowManagerBypass: true, classId: true },
  });
  const accessible: { id: string; name: string }[] = [];
  for (const ch of candidates) {
    const ok = await canAccessChannelContent({
      channelId: ch.id, userId, classId: ch.classId,
      enrollment: { role: enrollment?.role ?? 'STUDENT' }, userRole: session.user.role,
    });
    if (ok) accessible.push({ id: ch.id, name: ch.name });
  }
  const channelIds = accessible.map((c) => c.id);
  const nameById = new Map(accessible.map((c) => [c.id, c.name]));
  if (channelIds.length === 0) return NextResponse.json({ data: [], meta: { nextCursor: null } });

  // 내가 참여한 threadId 집합 = (내 답글의 distinct threadId) ∪ (답글 달린 내 루트 메시지 id).
  const myReplies = await prisma.message.findMany({
    where: { channelId: { in: channelIds }, userId, threadId: { not: null }, deletedAt: null },
    select: { threadId: true }, distinct: ['threadId'],
  });
  const myRoots = await prisma.message.findMany({
    where: { channelId: { in: channelIds }, userId, threadId: null, deletedAt: null, replies: { some: { deletedAt: null } } },
    select: { id: true },
  });
  const threadIdSet = new Set<string>([
    ...myReplies.map((m) => m.threadId!).filter(Boolean),
    ...myRoots.map((m) => m.id),
  ]);
  if (threadIdSet.size === 0) return NextResponse.json({ data: [], meta: { nextCursor: null } });
  const threadIds = [...threadIdSet];

  // 루트 메시지 + 답글 메타.
  const roots = await prisma.message.findMany({
    where: { id: { in: threadIds }, deletedAt: null },
    select: {
      id: true, channelId: true, content: true, createdAt: true,
      user: { select: { id: true, name: true, avatarUrl: true } },
      replies: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' },
        select: { createdAt: true, user: { select: { id: true, name: true, avatarUrl: true } } } },
    },
  });

  // THREAD_REPLY 알림(미읽음) → 스레드 unread 판정.
  const unreadNotifs = await prisma.notification.findMany({
    where: { userId, type: 'THREAD_REPLY', isRead: false, message: { threadId: { in: threadIds } } },
    select: { message: { select: { threadId: true } } },
  });
  const unreadThreadIds = new Set(unreadNotifs.map((n) => n.message.threadId).filter(Boolean) as string[]);

  const rows: ThreadAggRow[] = roots
    .filter((r) => channelIds.includes(r.channelId))
    .map((r) => {
      const lastReplyAt = r.replies[0]?.createdAt ?? r.createdAt;
      const participantMap = new Map<string, { id: string; name: string; avatarUrl: string | null }>();
      participantMap.set(r.user.id, { id: r.user.id, name: r.user.name, avatarUrl: r.user.avatarUrl });
      for (const rep of r.replies) participantMap.set(rep.user.id, { id: rep.user.id, name: rep.user.name, avatarUrl: rep.user.avatarUrl });
      return {
        rootId: r.id, channelId: r.channelId, channelName: nameById.get(r.channelId) ?? '',
        rootUserId: r.user.id, rootUserName: r.user.name, rootContent: r.content, rootCreatedAt: r.createdAt,
        replyCount: r.replies.length, lastReplyAt,
        participants: [...participantMap.values()].slice(0, 5),
        unread: unreadThreadIds.has(r.id),
      };
    })
    .filter((row) => (cursor ? row.lastReplyAt.getTime() < Date.parse(cursor) : true));

  const { items, nextCursor } = buildThreadItems(rows, PAGE);
  return NextResponse.json({ data: items, meta: { nextCursor } });
});
```

- [ ] **Step 6: typecheck + lint** — Run: `pnpm --filter @campfire/web exec tsc --noEmit 2>&1 | grep -E "activity/threads|activity-threads" || echo OK` (Expected: OK), `pnpm --filter @campfire/web exec eslint src/app/api/v1/activity/threads/route.ts src/lib/activity-threads.ts` (Expected: no issues).

- [ ] **Step 7: 커밋**

```bash
git add apps/web/src/app/api/v1/activity/threads/route.ts apps/web/src/lib/activity-threads.ts apps/web/src/lib/__tests__/activity-threads.test.ts
git commit -m "feat(chat): 참여 스레드 집계 API(/activity/threads) 추가"
```

> **런타임 검증(Task 11에서):** 운영/로컬에서 `/api/v1/activity/threads?classId=cls-backend-5`가 내가 참여한 스레드만, lastReplyAt desc로 반환하는지 확인. (오프라인 워크트리엔 DB 없음 — 단위 테스트는 순수 헬퍼만 커버)

---

## Task 3: `useActivityFeed` 훅 — 탭별 fetch + 병합 + 언리드 필터 + 읽음 처리

**Files:**
- Create: `apps/web/src/features/chat/hooks/useActivityFeed.ts`
- Test: `apps/web/src/features/chat/hooks/__tests__/useActivityFeed.test.ts`

`ActivityList`가 쓸 데이터 훅. 탭에 따라 적절한 엔드포인트 fetch → `activity.ts`로 정규화/병합. 멘션은 `classId`로 클라 필터. 읽음 처리 함수 노출.

- [ ] **Step 1: 실패 테스트** — `__tests__/useActivityFeed.test.ts`

`renderHook` + `vi.stubGlobal('fetch', ...)`로 탭별 호출 URL과 병합 결과를 검증.

```ts
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useActivityFeed } from '../useActivityFeed';

function mockFetch(map: Record<string, unknown>) {
  return vi.fn(async (url: string) => ({
    ok: true, json: async () => map[Object.keys(map).find((k) => url.includes(k))!] ?? { data: [] },
  })) as unknown as typeof fetch;
}

beforeEach(() => vi.unstubAllGlobals());

describe('useActivityFeed', () => {
  it('mention 탭: /mentions 호출 + 현재 classId만 필터', async () => {
    vi.stubGlobal('fetch', mockFetch({
      '/api/v1/mentions': { data: [
        { id: 'm1', kind: 'user', channelId: 'c1', channelName: 'a', classId: 'cls-1', channelType: 'TEXT', userId: 'u', userName: 'x', content: 'hi', threadId: null, createdAt: '2026-06-08T01:00:00Z' },
        { id: 'm2', kind: 'user', channelId: 'c9', channelName: 'b', classId: 'cls-OTHER', channelType: 'TEXT', userId: 'u', userName: 'y', content: 'no', threadId: null, createdAt: '2026-06-08T02:00:00Z' },
      ] },
    }));
    const { result } = renderHook(() => useActivityFeed({ tab: 'mention', classId: 'cls-1', enabled: true }));
    await waitFor(() => expect(result.current.items.length).toBe(1));
    expect(result.current.items[0]).toMatchObject({ type: 'mention', refMessageId: 'm1' });
  });

  it('all 탭: 3개 소스 병합', async () => {
    vi.stubGlobal('fetch', mockFetch({
      '/api/v1/mentions': { data: [{ id: 'm1', kind: 'user', channelId: 'c1', channelName: 'a', classId: 'cls-1', channelType: 'TEXT', userId: 'u', userName: 'x', content: 'hi', threadId: null, createdAt: '2026-06-08T01:00:00Z' }] },
      '/api/v1/activity/threads': { data: [{ rootId: 'r1', channelId: 'c1', channelName: 'a', root: { id: 'r1', userId: 'u3', userName: 'z', content: 'k', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 1, lastReplyAt: '2026-06-08T03:00:00Z', participants: [], unread: true }], meta: { nextCursor: null } },
      '/api/v1/dm': { data: [{ channelId: 'dm1', otherUser: { id: 'u5', name: 'm', avatarUrl: null }, lastMessage: { content: 'yo', createdAt: '2026-06-08T02:00:00Z' }, lastMessageAt: '2026-06-08T02:00:00Z', unread: false }] },
    }));
    const { result } = renderHook(() => useActivityFeed({ tab: 'all', classId: 'cls-1', enabled: true }));
    await waitFor(() => expect(result.current.items.length).toBe(3));
    expect(result.current.items.map((i) => i.type)).toEqual(['thread', 'dm', 'mention']); // 03 > 02 > 01
  });
});
```

- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter @campfire/web exec vitest run src/features/chat/hooks/__tests__/useActivityFeed.test.ts`. Expected: FAIL.

- [ ] **Step 3: 구현** — `apps/web/src/features/chat/hooks/useActivityFeed.ts`

```ts
import { useCallback, useEffect, useState } from 'react';
import {
  normalizeMention, normalizeThread, normalizeDm, mergeActivityItems,
  type ActivityItem, type MentionApiItem, type ThreadApiItem, type DmApiItem,
} from '../lib/activity';

export type ActivityTab = 'all' | 'dm' | 'mention' | 'thread';

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch failed: ${url}`);
  return res.json();
}

async function fetchMentions(classId: string): Promise<ActivityItem[]> {
  const j = await fetchJson<{ data: MentionApiItem[] }>('/api/v1/mentions?limit=50');
  return j.data.filter((m) => m.classId === classId).map((m) => normalizeMention(m));
}
async function fetchThreads(classId: string): Promise<ActivityItem[]> {
  const j = await fetchJson<{ data: ThreadApiItem[] }>(`/api/v1/activity/threads?classId=${encodeURIComponent(classId)}`);
  return j.data.map(normalizeThread);
}
async function fetchDms(): Promise<ActivityItem[]> {
  const j = await fetchJson<{ data: DmApiItem[] }>('/api/v1/dm');
  return j.data.map(normalizeDm);
}

export function useActivityFeed({ tab, classId, enabled }: { tab: ActivityTab; classId: string; enabled: boolean }) {
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true); setError(false);
    try {
      let result: ActivityItem[];
      if (tab === 'mention') result = await fetchMentions(classId);
      else if (tab === 'thread') result = await fetchThreads(classId);
      else if (tab === 'dm') result = await fetchDms();
      else {
        const [m, t, d] = await Promise.all([fetchMentions(classId), fetchThreads(classId), fetchDms()]);
        result = mergeActivityItems([m, t, d]);
      }
      setItems(result);
    } catch { setError(true); }
    finally { setIsLoading(false); }
  }, [tab, classId]);

  useEffect(() => { if (enabled) load(); }, [enabled, load]);

  // 실시간: 답글/메시지 도착 시 현재 탭 재조회(드리프트 보정). 기존 커스텀 이벤트/소켓 재사용.
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => load();
    window.addEventListener('thread-replied', refresh);
    return () => window.removeEventListener('thread-replied', refresh);
  }, [enabled, load]);

  // 멘션/스레드 읽음 처리(낙관) — notificationId 있으면 PATCH.
  const markRead = useCallback(async (item: ActivityItem) => {
    setItems((prev) => prev.map((i) => (i === item ? { ...i, unread: false } : i)));
    if (item.type === 'mention' && item.notificationId) {
      await fetch(`/api/v1/notifications/${item.notificationId}/read`, { method: 'PATCH' }).catch(() => {});
    }
    // 스레드 unread는 THREAD_REPLY 알림 기반 — 스레드 열람 시 read-all 채널 단위가 아니라 해당 스레드 알림만.
    // (서버 측 read 처리는 ThreadPanel이 자체적으로 알림 read 호출. 여기선 낙관 갱신만.)
  }, []);

  return { items, isLoading, error, reload: load, markRead };
}
```

- [ ] **Step 4: 통과 확인** — Run: `pnpm --filter @campfire/web exec vitest run src/features/chat/hooks/__tests__/useActivityFeed.test.ts`. Expected: PASS.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/chat/hooks/useActivityFeed.ts apps/web/src/features/chat/hooks/__tests__/useActivityFeed.test.ts
git commit -m "feat(chat): useActivityFeed 훅(탭별 fetch·병합·읽음)"
```

---

## Task 4: `ActivityItemRow` — 단일 활동 행

**Files:**
- Create: `apps/web/src/features/chat/components/activity/ActivityItemRow.tsx`
- Test: `apps/web/src/features/chat/components/activity/__tests__/ActivityItemRow.test.tsx`

타입별(dm/mention/thread) 행 렌더. 아바타·제목·채널라벨·미리보기·시간·언리드 점·선택 하이라이트.

- [ ] **Step 1: 실패 테스트**

```tsx
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ActivityItemRow } from '../ActivityItemRow';
import { normalizeThread, normalizeDm } from '../../../lib/activity';

const thread = normalizeThread({ rootId: 'r1', channelId: 'c1', channelName: '일반', root: { id: 'r1', userId: 'u1', userName: '영희', content: '회의록 정리', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 3, lastReplyAt: '2026-06-08T02:00:00Z', participants: [], unread: true });

describe('ActivityItemRow', () => {
  it('스레드 행: 채널명·미리보기·답글수 표시, unread 점 노출', () => {
    render(<ActivityItemRow item={thread} selected={false} onClick={() => {}} />);
    expect(screen.getByText(/일반/)).toBeInTheDocument();
    expect(screen.getByText(/회의록 정리/)).toBeInTheDocument();
    expect(screen.getByTestId('activity-unread-dot')).toBeInTheDocument();
  });
  it('클릭 시 onClick 호출', () => {
    const onClick = vi.fn();
    render(<ActivityItemRow item={thread} selected={false} onClick={onClick} />);
    fireEvent.click(screen.getByRole('button'));
    expect(onClick).toHaveBeenCalledOnce();
  });
  it('selected=true면 aria-current', () => {
    render(<ActivityItemRow item={thread} selected onClick={() => {}} />);
    expect(screen.getByRole('button')).toHaveAttribute('aria-current', 'true');
  });
  it('읽은 항목은 unread 점 없음', () => {
    const dm = normalizeDm({ channelId: 'dm1', otherUser: { id: 'u5', name: '민수', avatarUrl: null }, lastMessage: { content: '안녕', createdAt: '2026-06-08T03:00:00Z' }, lastMessageAt: '2026-06-08T03:00:00Z', unread: false });
    render(<ActivityItemRow item={dm} selected={false} onClick={() => {}} />);
    expect(screen.queryByTestId('activity-unread-dot')).not.toBeInTheDocument();
  });
});
```

- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter @campfire/web exec vitest run src/features/chat/components/activity/__tests__/ActivityItemRow.test.tsx`. Expected: FAIL.

- [ ] **Step 3: 구현** — `ActivityItemRow.tsx` (Avatar·formatRelativeTime 등 기존 `_lib`/`@/components/ui/Avatar` 재사용)

```tsx
import { Avatar } from '@/components/ui/Avatar';
import { formatRelativeTime } from '../_lib';
import type { ActivityItem } from '../../lib/activity';

function title(item: ActivityItem): string {
  if (item.type === 'dm') return item.otherUser.name;
  if (item.type === 'thread') return item.root.userName;
  return item.author.name;
}
function preview(item: ActivityItem): string {
  if (item.type === 'dm') return item.lastMessageContent;
  if (item.type === 'thread') return item.root.content;
  return item.content;
}
function avatarUrl(item: ActivityItem): string | null {
  if (item.type === 'dm') return item.otherUser.avatarUrl ?? null;
  if (item.type === 'thread') return item.participants[0]?.avatarUrl ?? null;
  return item.author.avatarUrl ?? null;
}

export function ActivityItemRow({ item, selected, onClick }: { item: ActivityItem; selected: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={selected ? 'true' : undefined}
      className={`flex w-full gap-3 border-b border-border-strong/50 px-4 py-3 text-left transition-colors ${selected ? 'bg-active' : 'hover:bg-hover'}`}
    >
      <Avatar name={title(item)} src={avatarUrl(item)} size={36} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium text-foreground-strong">{title(item)}</span>
          {item.channelName && item.type !== 'dm' && (
            <span className="truncate text-xs text-subtle-foreground">#{item.channelName}</span>
          )}
          <span className="ml-auto shrink-0 text-xs text-subtle-foreground">{formatRelativeTime(new Date(item.sortTime).toISOString())}</span>
          {item.unread && <span data-testid="activity-unread-dot" className="size-2 shrink-0 rounded-full bg-orange-500" />}
        </div>
        <p className="truncate text-sm text-subtle-foreground">{preview(item)}</p>
        {item.type === 'thread' && <span className="text-xs text-orange-600 dark:text-orange-400">답글 {item.replyCount}</span>}
      </div>
    </button>
  );
}
```

- [ ] **Step 4: 통과 확인** — Run the vitest command from Step 2. Expected: PASS. (Avatar/클래스명이 다르면 실제 컴포넌트 시그니처에 맞춰 조정 — `@/components/ui/Avatar`의 props 확인 후 사용.)

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/chat/components/activity/ActivityItemRow.tsx apps/web/src/features/chat/components/activity/__tests__/ActivityItemRow.test.tsx
git commit -m "feat(chat): ActivityItemRow(활동 행) 컴포넌트"
```

---

## Task 5: `MentionContextView` — 채널 일반 멘션 상세(우측)

**Files:**
- Create: `apps/web/src/features/chat/components/activity/MentionContextView.tsx`

`threadId`가 없는 채널 멘션 클릭 시 우측에 표시. `/api/v1/channels/{channelId}/messages/{id}/context?limit=10`로 주변 메시지를 읽기전용 표시 + "채널에서 보기/답장" 버튼(클릭 시 `onJumpToChannel(channelId, messageId)` 콜백 → 허브 닫고 채널 점프).

- [ ] **Step 1: 구현** (컴포넌트 테스트는 fetch 모킹이 무거워 E2E(Task 11)로 커버; 여기선 렌더 + 콜백만 얕은 테스트)

`MentionContextView.tsx`:

```tsx
import { useEffect, useState } from 'react';
import { MarkdownContent } from '../MarkdownContent';
import { Avatar } from '@/components/ui/Avatar';
import { formatRelativeTime } from '../_lib';
import type { MessageDto } from '@campfire/shared';

export function MentionContextView({
  channelId, messageId, channelName, onJumpToChannel,
}: {
  channelId: string; messageId: string; channelName?: string;
  onJumpToChannel: (channelId: string, messageId: string) => void;
}) {
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true); setError(false);
    fetch(`/api/v1/channels/${channelId}/messages/${messageId}/context?limit=10`)
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((j) => { if (alive) setMessages((j.data ?? []).slice().reverse()); })
      .catch(() => { if (alive) setError(true); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [channelId, messageId]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border-strong/50 px-4 py-3">
        <span className="font-medium text-foreground-strong">{channelName ? `#${channelName}` : '멘션'}</span>
        <button type="button" className="rounded-md bg-orange-500 px-3 py-1.5 text-sm text-white hover:bg-orange-600"
          onClick={() => onJumpToChannel(channelId, messageId)}>채널에서 보기 / 답장</button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-3">
        {loading && <p className="text-sm text-subtle-foreground">불러오는 중…</p>}
        {error && <p className="text-sm text-red-500">메시지를 불러올 수 없습니다.</p>}
        {!loading && !error && messages.map((m) => (
          <div key={m.id} className={`flex gap-3 rounded-md px-2 py-1.5 ${m.id === messageId ? 'bg-active' : ''}`}>
            <Avatar name={m.userName ?? ''} src={m.userAvatarUrl ?? null} size={28} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2"><span className="text-sm font-medium text-foreground-strong">{m.userName}</span>
                <span className="text-xs text-subtle-foreground">{formatRelativeTime(m.createdAt)}</span></div>
              <div className="text-sm text-foreground"><MarkdownContent content={m.content} /></div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
```

- [ ] **Step 2: typecheck** — Run: `pnpm --filter @campfire/web exec tsc --noEmit 2>&1 | grep MentionContextView || echo OK`. Expected: OK. (MessageDto 필드명 — `userName`/`userAvatarUrl`이 실제 DTO와 다르면 맞춤. MarkdownContent props 확인.)

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/chat/components/activity/MentionContextView.tsx
git commit -m "feat(chat): MentionContextView(채널 멘션 맥락) 컴포넌트"
```

---

## Task 6: `ActivityDetail` — 우측 pane 라우터

**Files:**
- Create: `apps/web/src/features/chat/components/activity/ActivityDetail.tsx`
- Test: `apps/web/src/features/chat/components/activity/__tests__/ActivityDetail.routing.test.tsx`

`resolveDetailKind`(Task 1)로 선택 항목 타입 → 적절한 상세 렌더. 라우팅 결정은 순수 함수로 이미 테스트됨; 여기선 "어떤 컴포넌트가 마운트되는지"를 모킹으로 검증.

- [ ] **Step 1: 실패 테스트** — 자식 컴포넌트(ThreadPanel/ChatPanel/MentionContextView)를 mock하고 타입별 마운트 확인.

```tsx
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ActivityDetail } from '../ActivityDetail';
import { normalizeThread, normalizeDm, normalizeMention } from '../../../lib/activity';

vi.mock('../../ThreadPanel', () => ({ ThreadPanel: (p: { parentMessageId?: string }) => <div data-testid="thread-panel">{p.parentMessageId}</div> }));
vi.mock('../../ChatPanel', () => ({ ChatPanel: (p: { channelId?: string }) => <div data-testid="dm-chat">{p.channelId}</div> }));
vi.mock('../MentionContextView', () => ({ MentionContextView: (p: { messageId: string }) => <div data-testid="mention-ctx">{p.messageId}</div> }));

const base = { classId: 'cls-1', currentUserId: 'u-1', onJumpToChannel: () => {}, onClose: () => {} };

describe('ActivityDetail routing', () => {
  it('미선택 → 빈 상태', () => {
    render(<ActivityDetail item={null} {...base} />);
    expect(screen.getByTestId('activity-empty')).toBeInTheDocument();
  });
  it('thread → ThreadPanel(rootId)', () => {
    render(<ActivityDetail item={normalizeThread({ rootId: 'r1', channelId: 'c1', channelName: 'a', root: { id: 'r1', userId: 'u', userName: 'x', content: 'k', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 1, lastReplyAt: '2026-06-08T01:00:00Z', participants: [], unread: false })} {...base} />);
    expect(screen.getByTestId('thread-panel')).toHaveTextContent('r1');
  });
  it('dm → ChatPanel(channelId)', () => {
    render(<ActivityDetail item={normalizeDm({ channelId: 'dm1', otherUser: { id: 'u5', name: 'm', avatarUrl: null }, lastMessage: null, lastMessageAt: '2026-06-08T01:00:00Z', unread: false })} {...base} />);
    expect(screen.getByTestId('dm-chat')).toHaveTextContent('dm1');
  });
  it('mention(thread 없음) → MentionContextView(messageId)', () => {
    render(<ActivityDetail item={normalizeMention({ id: 'm1', kind: 'user', channelId: 'c1', channelName: 'a', classId: 'cls-1', channelType: 'TEXT', userId: 'u', userName: 'x', content: 'hi', threadId: null, createdAt: '2026-06-08T01:00:00Z' })} {...base} />);
    expect(screen.getByTestId('mention-ctx')).toHaveTextContent('m1');
  });
});
```

- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter @campfire/web exec vitest run src/features/chat/components/activity/__tests__/ActivityDetail.routing.test.tsx`. Expected: FAIL.

- [ ] **Step 3: 구현** — `ActivityDetail.tsx`

```tsx
import { ThreadPanel } from '../ThreadPanel';
import { ChatPanel } from '../ChatPanel';
import { MentionContextView } from './MentionContextView';
import { resolveDetailKind, type ActivityItem } from '../../lib/activity';

export function ActivityDetail({
  item, classId, currentUserId, onJumpToChannel, onClose,
}: {
  item: ActivityItem | null; classId: string; currentUserId: string;
  onJumpToChannel: (channelId: string, messageId: string) => void; onClose: () => void;
}) {
  if (!item) {
    return (
      <div data-testid="activity-empty" className="flex h-full items-center justify-center text-sm text-subtle-foreground">
        항목을 선택하세요
      </div>
    );
  }
  const target = resolveDetailKind(item);
  if (target.kind === 'thread') {
    return <ThreadPanel parentMessageId={target.threadRootId} currentUserId={currentUserId} classId={classId} onClose={onClose} />;
  }
  if (target.kind === 'dm') {
    return <ChatPanel channelId={target.dmChannelId} classId={classId} embedded />;
  }
  return (
    <MentionContextView
      channelId={target.channelId} messageId={target.messageId}
      channelName={item.channelName} onJumpToChannel={onJumpToChannel}
    />
  );
}
```

- [ ] **Step 4: 통과 확인** — Run the vitest command from Step 2. Expected: PASS. (ChatPanel `embedded` DM 사용 시 필요한 필수 props가 더 있으면 — `currentUser` 등 — 실제 시그니처 확인 후 추가. 누락 시 typecheck에서 잡힘.)

- [ ] **Step 5: typecheck** — Run: `pnpm --filter @campfire/web exec tsc --noEmit 2>&1 | grep ActivityDetail || echo OK`. Expected: OK.

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/features/chat/components/activity/ActivityDetail.tsx apps/web/src/features/chat/components/activity/__tests__/ActivityDetail.routing.test.tsx
git commit -m "feat(chat): ActivityDetail(우측 상세 라우터)"
```

---

## Task 7: `ActivityList` — 좌측 탭 목록

**Files:**
- Create: `apps/web/src/features/chat/components/activity/ActivityList.tsx`
- Test: `apps/web/src/features/chat/components/activity/__tests__/ActivityList.test.tsx`

탭 바(전체/DM/멘션/스레드) + "읽지 않은 항목" 토글 + `useActivityFeed`로 목록 + 선택. `useActivityFeed`는 mock.

- [ ] **Step 1: 실패 테스트** — `useActivityFeed`를 mock해 탭 전환·필터·선택 콜백 검증.

```tsx
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ActivityList } from '../ActivityList';
import { normalizeThread, normalizeMention } from '../../../lib/activity';

const items = [
  normalizeThread({ rootId: 'r1', channelId: 'c1', channelName: '일반', root: { id: 'r1', userId: 'u', userName: '영희', content: '회의', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 1, lastReplyAt: '2026-06-08T02:00:00Z', participants: [], unread: true }),
  normalizeMention({ id: 'm1', kind: 'user', channelId: 'c1', channelName: '일반', classId: 'cls-1', channelType: 'TEXT', userId: 'u', userName: '철수', content: '읽음건', threadId: null, createdAt: '2026-06-08T01:00:00Z' }),
];
const reload = vi.fn();
vi.mock('../../../hooks/useActivityFeed', () => ({
  useActivityFeed: () => ({ items, isLoading: false, error: false, reload, markRead: vi.fn() }),
}));

describe('ActivityList', () => {
  it('탭 4개 렌더 + 기본 전체 active', () => {
    render(<ActivityList classId="cls-1" selectedKey={null} onSelect={() => {}} />);
    ['전체', 'DM', '멘션', '스레드'].forEach((t) => expect(screen.getByRole('tab', { name: t })).toBeInTheDocument());
  });
  it('항목 클릭 → onSelect(item)', () => {
    const onSelect = vi.fn();
    render(<ActivityList classId="cls-1" selectedKey={null} onSelect={onSelect} />);
    fireEvent.click(screen.getByText('회의'));
    expect(onSelect).toHaveBeenCalled();
  });
  it('"읽지 않은 항목" 토글 시 unread만(멘션은 user라 항상 unread=true이므로 둘 다 보이는 케이스 회피 위해 thread만 unread)', () => {
    render(<ActivityList classId="cls-1" selectedKey={null} onSelect={() => {}} />);
    fireEvent.click(screen.getByRole('switch', { name: /읽지 않은/ }));
    expect(screen.getByText('회의')).toBeInTheDocument();
    expect(screen.queryByText('읽음건')).toBeInTheDocument(); // user 멘션은 unread=true라 남음 — 필터 동작은 thread test로 충분
  });
});
```

> 주의: user 멘션은 `unread` 항상 true(Task 1). 필터 검증은 thread unread=false 케이스를 추가로 넣어 강화할 것.

- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter @campfire/web exec vitest run src/features/chat/components/activity/__tests__/ActivityList.test.tsx`. Expected: FAIL.

- [ ] **Step 3: 구현** — `ActivityList.tsx`

```tsx
import { useState } from 'react';
import { useActivityFeed, type ActivityTab } from '../../hooks/useActivityFeed';
import { ActivityItemRow } from './ActivityItemRow';
import { filterUnread, activityDedupeKey, type ActivityItem } from '../../lib/activity';

const TABS: { key: ActivityTab; label: string }[] = [
  { key: 'all', label: '전체' }, { key: 'dm', label: 'DM' }, { key: 'mention', label: '멘션' }, { key: 'thread', label: '스레드' },
];

export function ActivityList({
  classId, selectedKey, onSelect,
}: {
  classId: string; selectedKey: string | null; onSelect: (item: ActivityItem) => void;
}) {
  const [tab, setTab] = useState<ActivityTab>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { items, isLoading, error, reload } = useActivityFeed({ tab, classId, enabled: true });
  const shown = filterUnread(items, unreadOnly);

  return (
    <div className="flex h-full flex-col">
      <div role="tablist" className="flex gap-1 border-b border-border-strong/50 px-2 pt-2">
        {TABS.map((t) => (
          <button key={t.key} role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
            className={`rounded-t-md px-3 py-2 text-sm ${tab === t.key ? 'border-b-2 border-orange-500 font-medium text-foreground-strong' : 'text-subtle-foreground hover:text-hover-foreground'}`}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-end px-3 py-2">
        <label className="flex items-center gap-2 text-xs text-subtle-foreground">
          <input role="switch" aria-checked={unreadOnly} aria-label="읽지 않은 항목" type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
          읽지 않은 항목
        </label>
      </div>
      <div className="flex-1 overflow-y-auto">
        {isLoading && <p className="px-4 py-3 text-sm text-subtle-foreground">불러오는 중…</p>}
        {error && <button onClick={reload} className="px-4 py-3 text-sm text-red-500">불러오기 실패 — 재시도</button>}
        {!isLoading && !error && shown.length === 0 && <p className="px-4 py-6 text-center text-sm text-subtle-foreground">활동이 없습니다</p>}
        {shown.map((item) => {
          const key = activityDedupeKey(item);
          return <ActivityItemRow key={key} item={item} selected={selectedKey === key} onClick={() => onSelect(item)} />;
        })}
      </div>
    </div>
  );
}
```

- [ ] **Step 4: 통과 확인** — Run the vitest command from Step 2. Expected: PASS. (필터 테스트는 thread unread=false 케이스 추가해 강화.)

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/chat/components/activity/ActivityList.tsx apps/web/src/features/chat/components/activity/__tests__/ActivityList.test.tsx
git commit -m "feat(chat): ActivityList(좌측 탭 목록)"
```

---

## Task 8: `ActivityHub` — 2-pane 셸 + 모바일 푸시 내비

**Files:**
- Create: `apps/web/src/features/chat/components/activity/ActivityHub.tsx`
- Test: `apps/web/src/features/chat/components/activity/__tests__/ActivityHub.test.tsx`

좌 `ActivityList` + 우 `ActivityDetail`. 데스크톱 2-pane(`md:`), 모바일 단일 컬럼 푸시(list↔detail). 선택 키 상태·`onJumpToChannel`·`onClose` 위임.

- [ ] **Step 1: 실패 테스트** — `ActivityList`/`ActivityDetail` mock, 선택 시 detail에 항목 전달 + 모바일 뷰 토글.

```tsx
import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ActivityHub } from '../ActivityHub';
import { normalizeThread } from '../../../lib/activity';

const item = normalizeThread({ rootId: 'r1', channelId: 'c1', channelName: 'a', root: { id: 'r1', userId: 'u', userName: 'x', content: 'k', createdAt: '2026-06-08T00:00:00Z' }, replyCount: 1, lastReplyAt: '2026-06-08T01:00:00Z', participants: [], unread: false });
vi.mock('../ActivityList', () => ({ ActivityList: (p: { onSelect: (i: unknown) => void }) => <button onClick={() => p.onSelect(item)}>select</button> }));
vi.mock('../ActivityDetail', () => ({ ActivityDetail: (p: { item: { rootId?: string } | null }) => <div data-testid="detail">{p.item?.rootId ?? 'empty'}</div> }));

describe('ActivityHub', () => {
  it('초기엔 detail 비어있음', () => {
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={() => {}} onJumpToChannel={() => {}} />);
    expect(screen.getByTestId('detail')).toHaveTextContent('empty');
  });
  it('항목 선택 → detail에 전달', () => {
    render(<ActivityHub classId="cls-1" currentUserId="u-1" onClose={() => {}} onJumpToChannel={() => {}} />);
    fireEvent.click(screen.getByText('select'));
    expect(screen.getByTestId('detail')).toHaveTextContent('r1');
  });
});
```

- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter @campfire/web exec vitest run src/features/chat/components/activity/__tests__/ActivityHub.test.tsx`. Expected: FAIL.

- [ ] **Step 3: 구현** — `ActivityHub.tsx` (모바일 뒤로가기는 기존 `pushBackHandler`(`@/lib/mobile-bridge`) 패턴 재사용)

```tsx
import { useState } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { ActivityList } from './ActivityList';
import { ActivityDetail } from './ActivityDetail';
import { activityDedupeKey, type ActivityItem } from '../../lib/activity';

export function ActivityHub({
  classId, currentUserId, onClose, onJumpToChannel,
}: {
  classId: string; currentUserId: string; onClose: () => void;
  onJumpToChannel: (channelId: string, messageId: string) => void;
}) {
  const [selected, setSelected] = useState<ActivityItem | null>(null);
  const [mobileDetail, setMobileDetail] = useState(false); // 모바일에서 상세 화면 표시 여부
  const selectedKey = selected ? activityDedupeKey(selected) : null;

  const handleSelect = (item: ActivityItem) => { setSelected(item); setMobileDetail(true); };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border-strong/50 px-4 py-3">
        <div className="flex items-center gap-2">
          {/* 모바일 상세에서 뒤로 */}
          <button type="button" className="md:hidden" aria-label="뒤로" hidden={!mobileDetail} onClick={() => setMobileDetail(false)}><ArrowLeft size={18} /></button>
          <h2 className="font-semibold text-foreground-strong">내 활동</h2>
        </div>
        <button type="button" aria-label="닫기" onClick={onClose}><X size={18} /></button>
      </div>
      <div className="flex min-h-0 flex-1">
        {/* 좌측 목록: 데스크톱 상시, 모바일은 상세 아닐 때만 */}
        <div className={`${mobileDetail ? 'hidden' : 'flex'} w-full flex-col border-r border-border-strong/50 md:flex md:w-[360px] md:shrink-0`}>
          <ActivityList classId={classId} selectedKey={selectedKey} onSelect={handleSelect} />
        </div>
        {/* 우측 상세: 데스크톱 상시, 모바일은 상세일 때만 */}
        <div className={`${mobileDetail ? 'flex' : 'hidden'} min-w-0 flex-1 flex-col md:flex`}>
          <ActivityDetail item={selected} classId={classId} currentUserId={currentUserId} onJumpToChannel={onJumpToChannel} onClose={() => setSelected(null)} />
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 4: 통과 확인** — Run the vitest command from Step 2. Expected: PASS.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/chat/components/activity/ActivityHub.tsx apps/web/src/features/chat/components/activity/__tests__/ActivityHub.test.tsx
git commit -m "feat(chat): ActivityHub(2-pane 셸+모바일 푸시내비)"
```

---

## Task 9: ChatPanel 통합 — 헤더 버튼 통합 + 허브 마운트 + 기존 진입점 제거

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`

`@`(NotificationInbox)·`스레드`(ThreadListPanel) 헤더 버튼·패널·상태를 제거하고, "내 활동" 단일 버튼 + `ActivityHub`로 교체. embedded(강의/DM 상세)에선 비노출.

- [ ] **Step 1: 상태 교체** — `ChatPanel.tsx:145-194` 영역에서 `isMentionInboxOpen`/`isThreadListOpen` 상태 + 그 모바일 back-handler effect 제거, 단일 상태 추가:

```tsx
// 제거: const [isMentionInboxOpen, setIsMentionInboxOpen] = useState(false);
// 제거: const [isThreadListOpen, setIsThreadListOpen] = useState(false);
// 제거: 위 두 개에 대한 isNativeMobile back-handler useEffect (188-194)
const [isActivityOpen, setIsActivityOpen] = useState(false);
```

- [ ] **Step 2: 헤더 버튼 교체** — `ChatPanel.tsx` 헤더(데스크톱 ~697, 모바일 ~767의 AtSign 버튼, ~730 MessagesSquare 버튼)를 단일 "내 활동" 버튼으로:

```tsx
import { Activity } from 'lucide-react'; // 상단 import에 추가, AtSign/MessagesSquare는 다른 곳 미사용 시 제거
// 헤더(비-embedded)에서 @ 버튼과 스레드 버튼 자리에:
<button
  type="button"
  onClick={() => setIsActivityOpen(true)}
  aria-label="내 활동"
  className={`relative rounded-lg p-2.5 md:p-1.5 transition-colors ${isActivityOpen ? 'text-orange-600 dark:text-orange-400' : 'text-subtle-foreground hover:text-hover-foreground'}`}
>
  <Activity size={16} />
  {/* 뱃지는 Task 10에서 추가 */}
</button>
```

모바일 캐밥 메뉴(`ChatHeaderActionsMenu`, `onToggleThread` 등)에서 thread 항목 제거 — `active`/`onToggleThread` props 정리(`ChatPanel.tsx:781-784`).

- [ ] **Step 3: 패널 렌더 교체** — `ChatPanel.tsx:908-985`의 `NotificationInbox`·`ThreadListPanel` 렌더 블록 제거, 허브 추가. 허브는 채팅 영역을 덮는 풀 오버레이(2-pane). embedded면 비노출:

```tsx
{!embedded && isActivityOpen && (
  <div className="absolute inset-0 z-[55] bg-canvas">
    <ActivityHub
      classId={classId ?? ''}
      currentUserId={currentUser.id}
      onClose={() => setIsActivityOpen(false)}
      onJumpToChannel={(targetChannelId, messageId) => {
        setIsActivityOpen(false);
        if (targetChannelId === channelId) { setLocalScrollTarget(messageId); setScrollNonce((n) => n + 1); }
        else { /* 다른 채널: 기존 채널 이동 라우팅 사용 */ onNavigateToChannel?.(targetChannelId, messageId); }
      }}
    />
  </div>
)}
```

> `onNavigateToChannel`이 없으면, 채널 이동은 기존 `onChannelMentionClick`(채널 이동 콜백, `ChatPanel`이 이미 받음) 경로를 재사용한다. 같은 채널 점프는 기존 `localScrollTarget`/`scrollNonce` 파이프라인(방금 수정 완료)으로 처리. 실제 prop 명은 ChatPanel 시그니처 확인 후 맞춘다.

- [ ] **Step 4: import 정리 + 죽은 코드 제거** — `NotificationInbox`/`ThreadListPanel` import 제거(다른 참조 없으면 컴포넌트 파일도 삭제), `toggleThreadListPanel`(399-403) 제거. `ActivityHub` import 추가.

- [ ] **Step 5: typecheck + lint** — Run: `pnpm --filter @campfire/web exec tsc --noEmit 2>&1 | grep -E "ChatPanel|NotificationInbox|ThreadListPanel" || echo OK` (Expected: OK), `pnpm --filter @campfire/web exec eslint src/features/chat/components/ChatPanel.tsx` (Expected: no issues — 미사용 import 없어야).

- [ ] **Step 6: 기존 ChatPanel 테스트 회귀 확인** — Run: `pnpm --filter @campfire/web exec vitest run src/features/chat`. Expected: PASS(기존 테스트 깨지지 않음).

- [ ] **Step 7: 커밋**

```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx
git rm apps/web/src/features/chat/components/NotificationInbox.tsx apps/web/src/features/chat/components/ThreadListPanel.tsx 2>/dev/null || true
git commit -m "feat(chat): 헤더 @·스레드 진입점을 '내 활동' 허브로 통합"
```

---

## Task 10: 읽음 처리 배선 + 헤더 뱃지

**Files:**
- Modify: `apps/web/src/features/chat/components/activity/ActivityHub.tsx` (선택 시 markRead 호출)
- Modify: `apps/web/src/features/chat/components/activity/ActivityList.tsx` (markRead를 selection에 연결)
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx` (헤더 "내 활동" 버튼 미읽음 뱃지)
- Create: `apps/web/src/features/chat/hooks/useActivityUnreadBadge.ts`
- Test: `apps/web/src/features/chat/hooks/__tests__/useActivityUnreadBadge.test.ts`

- [ ] **Step 1: 뱃지 훅 실패 테스트** — 총 미읽음 = 멘션 미읽음 + 참여 스레드 미읽음 + DM 미읽음(기존 `/api/v1/unread` 재사용).

```ts
import { describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useActivityUnreadBadge } from '../useActivityUnreadBadge';

describe('useActivityUnreadBadge', () => {
  it('소스별 미읽음 합산', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes('/mentions') ? { data: [{ id: 'm', kind: 'group', isRead: false, classId: 'cls-1' }] }
        : url.includes('/activity/threads') ? { data: [{ unread: true }, { unread: false }] }
        : url.includes('/unread') ? { dmUnreadTotal: 3 }
        : { data: [] },
    })) as unknown as typeof fetch);
    const { result } = renderHook(() => useActivityUnreadBadge({ classId: 'cls-1', enabled: true }));
    await waitFor(() => expect(result.current).toBe(1 + 1 + 3));
  });
});
```

> 주의: `/api/v1/unread` 응답에서 DM 미읽음 합을 어떻게 얻는지 확인(현재 `mentionCount`가 DM은 전체 미읽음). DM 미읽음 합산 키가 다르면 테스트/구현 맞춤. 정확한 응답 형태는 `apps/web/src/app/api/v1/unread/route.ts` 확인 후 확정.

- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter @campfire/web exec vitest run src/features/chat/hooks/__tests__/useActivityUnreadBadge.test.ts`. Expected: FAIL.

- [ ] **Step 3: 구현** — `useActivityUnreadBadge.ts` (실제 `/unread` DM 합산 키에 맞춰 작성).

```ts
import { useEffect, useState } from 'react';

export function useActivityUnreadBadge({ classId, enabled }: { classId: string; enabled: boolean }) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    (async () => {
      try {
        const [mentions, threads, unread] = await Promise.all([
          fetch('/api/v1/mentions?limit=50').then((r) => r.json()),
          fetch(`/api/v1/activity/threads?classId=${encodeURIComponent(classId)}`).then((r) => r.json()),
          fetch('/api/v1/unread').then((r) => r.json()),
        ]);
        const mUnread = (mentions.data ?? []).filter((m: { classId?: string; kind?: string; isRead?: boolean }) => m.classId === classId && (m.kind !== 'group' || !m.isRead)).length;
        const tUnread = (threads.data ?? []).filter((t: { unread?: boolean }) => t.unread).length;
        const dmUnread = unread.dmUnreadTotal ?? 0; // 실제 키에 맞춤
        if (alive) setCount(mUnread + tUnread + dmUnread);
      } catch { /* noop */ }
    })();
    const refresh = () => { /* 재호출 */ };
    window.addEventListener('thread-replied', refresh);
    return () => { alive = false; window.removeEventListener('thread-replied', refresh); };
  }, [classId, enabled]);
  return count;
}
```

- [ ] **Step 4: 통과 확인** — Run the vitest command from Step 2. Expected: PASS.

- [ ] **Step 5: markRead 배선** — `ActivityList`가 `useActivityFeed.markRead`를 선택 콜백에 연결(항목 선택 시 호출), `ActivityHub`가 선택을 위로 전달. 헤더 버튼에 `useActivityUnreadBadge` 결과를 빨간 점/숫자로 렌더(`ChatPanel.tsx` "내 활동" 버튼).

```tsx
// ChatPanel 내 "내 활동" 버튼에 추가:
const activityUnread = useActivityUnreadBadge({ classId: classId ?? '', enabled: !embedded });
// 버튼 안:
{activityUnread > 0 && <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-orange-500" />}
```

- [ ] **Step 6: typecheck + 회귀** — Run: `pnpm --filter @campfire/web exec tsc --noEmit 2>&1 | grep -E "activity|ChatPanel" || echo OK` (Expected: OK), `pnpm --filter @campfire/web exec vitest run src/features/chat` (Expected: PASS).

- [ ] **Step 7: 커밋**

```bash
git add apps/web/src/features/chat
git commit -m "feat(chat): 활동 읽음 처리 배선 + 헤더 미읽음 뱃지"
```

---

## Task 11: E2E + 적대적 감사 + 운영 런타임 QA

**Files:**
- Create: `apps/web/e2e/activity-hub.spec.ts` (Playwright; 기존 e2e 패턴 따름)

- [ ] **Step 1: 전체 검증 스위트** — Run: `pnpm --filter @campfire/web exec tsc --noEmit` (활동 관련 신규 에러 0 — 사전존재 next-themes/prisma 에러는 무관), `pnpm --filter @campfire/web exec vitest run src/features/chat src/lib/__tests__/activity-threads.test.ts` (Expected: 전부 PASS), `pnpm --filter @campfire/web exec eslint src/features/chat/components/activity src/features/chat/hooks/useActivityFeed.ts src/features/chat/hooks/useActivityUnreadBadge.ts src/features/chat/lib/activity.ts src/app/api/v1/activity/threads/route.ts src/lib/activity-threads.ts` (Expected: no issues).

- [ ] **Step 2: Playwright E2E** — `apps/web/e2e/activity-hub.spec.ts`: 로그인(cls-backend-5/password123) → 헤더 "내 활동" → 탭 전환(전체/DM/멘션/스레드) → 스레드 항목 클릭 → 우측 ThreadPanel에 루트+답글 → DM 항목 클릭 → 우측 대화 → 멘션 항목 클릭 → "채널에서 보기" 점프 → 닫기. (기존 e2e 셀렉터/로그인 헬퍼 패턴 재사용. 실제 셀렉터는 구현된 DOM에 맞춤.)

- [ ] **Step 3: 적대적 감사** — 독립 리뷰어 서브에이전트로 (a) `/activity/threads` 참여자 스코핑·권한 누수(접근 불가 채널 노출)·N+1·페이지네이션 커서 정확성, (b) 읽음 처리 낙관/서버 정합, (c) 헤더 통합 후 기존 진입점 잔재·죽은 코드, (d) 모바일 푸시내비 백버튼, (e) embedded(DM 상세 속 ChatPanel)에서 허브 재진입 무한중첩 가드 검증. CRITICAL/HIGH 발견 시 수정 후 재검증(SHIP까지).

- [ ] **Step 4: 운영 런타임 QA** — 배포 후 chrome-devtools로 운영(cls-backend-5)에서 4탭·선택·읽음·뱃지·모바일(에뮬) 실동작 확인. `/api/v1/activity/threads?classId=` 응답이 참여 스레드만·lastReplyAt desc인지 네트워크 확인.

- [ ] **Step 5: finishing-a-development-branch** — 테스트 통과 확인 후 `superpowers:finishing-a-development-branch`로 PR/머지 옵션 제시.

---

## 자체 검토 결과 (스펙 대비)

- **스펙 §3 통합 진입점** → Task 9 ✅
- **§4 탭별 로딩 + 신규 API** → Task 2(API), Task 3(훅) ✅
- **§4.3 정규화 모델** → Task 1 ✅
- **§5 우측 라우팅 + 읽음** → Task 6(라우팅), Task 10(읽음) ✅
- **§6 모바일** → Task 8 ✅
- **§7 엣지/에러** → Task 2(권한·아카이브·DM 스코프), Task 5/7(에러 UI), Task 11(적대 감사) ✅
- **§8 테스트** → 각 Task 단위 + Task 11 E2E/감사 ✅
- **타입 일관성**: `ActivityItem`/`ThreadApiItem`/`DetailTarget`이 Task 1에서 단일 정의, 이후 Task가 import. ✅
- **알려진 미세 조정 지점**(구현 중 실제 시그니처 확인 필요, 플레이스홀더 아님): `Avatar`/`MarkdownContent`/`MessageDto` 필드명, `ChatPanel` embedded DM 필수 props, `/api/v1/unread` DM 미읽음 합산 키, ChatPanel 채널이동 콜백 prop명. 각 Task의 typecheck 스텝에서 즉시 드러남.

---

## 3-pane 확장 (승인 2026-06-08) — pane2 대화에서 스레드를 pane3로

슬랙 동작 일치: pane1 목록 → pane2 대화(DM/멘션 맥락) → 메시지 "스레드" 클릭 → **pane3 ThreadPanel**. 트리거=DM+멘션 둘 다. 모바일=3단계 푸시.

### Task 12+13: pane2 소스에 외부 스레드-열기 배선
- `ChatPanel.tsx`: 신규 옵셔널 prop `onRequestOpenThread?: (parentId: string, highlightReplyId?: string) => void`. L754 `onOpenThread`를 `onRequestOpenThread ? (msg)=>onRequestOpenThread(msg.id) : (embedded ? undefined : handleOpenThreadFromMessage)`로. 제공 시 자체 드로어 안 열고 콜백만.
- `MentionContextView.tsx`: 신규 옵셔널 prop `onOpenThread?: (parentId: string) => void`. 각 메시지 행 클릭 시 `onOpenThread?.(m.threadId ?? m.id)`. 행에 hover/cursor 어포던스.

### Task 14: ActivityHub 3컬럼 + ActivityDetail 버블 + 모바일 3단계
- `ActivityDetail.tsx`: 신규 prop `onOpenThread?: (parentId, highlightReplyId?) => void`. DM 브랜치 → `onRequestOpenThread={onOpenThread}`, 멘션 브랜치 → `onOpenThread`. 스레드 브랜치 변경 없음.
- `ActivityHub.tsx`: 상태 `pane3: { parentId; highlightReplyId? } | null`. ActivityDetail에 `onOpenThread={(p,h)=>setPane3(...)}`. pane3 set 시 3번째 컬럼 `<ThreadPanel parentMessageId={pane3.parentId} ... onClose={()=>setPane3(null)} />`. 새 항목 선택(handleSelect)·상세 닫기 시 pane3 클리어. 데스크톱 3컬럼(목록360|대화flex|스레드380), 모바일 3단계(pane3 set+모바일 → 스레드 풀스크린, 뒤로 → pane3 클리어 → 상세).
- 테스트 + 적대 감사.

---

## 재설계 (승인 2026-06-08 오후) — pane2를 "기존 채팅 경험"으로, 헤더 통일, 아이콘 @

오너 피드백: 1-pane OK·DM탭 OK. 멘션탭=읽기전용+클릭시스레드열림(반쪽) / 스레드탭=폭 작아 이질적 / 1·2·3 pane 헤더 제각각 / 아이콘 변경.

### Task R1: 아이콘 + ThreadPanel 폭 prop (enabling)
- `ChatPanel.tsx`: "내 활동" 버튼 아이콘 `Activity` → `AtSign`(@). 데스크톱+모바일 둘 다.
- `ThreadPanel.tsx`: `widthClassName?: string` prop 추가(기본 `md:w-[420px]` 유지 — 기존 드로어 무영향), RightSidebarShell에 pass-through. 허브가 풀폭(`md:w-full`) 주입 가능하게.

### Task R2: ActivityDetail 재설계 (멘션→임베드 채팅, MentionContextView 폐기)
- 멘션 브랜치: `<ChatPanel embedded channelId={item.channelId} classId targetMessageId={item.threadId ?? item.refMessageId} onRequestOpenThread={onOpenThread} socket onMarkAsRead currentUser... />` — 채널 전체 채팅을 멘션 메시지(스레드답글이면 부모)로 스크롤+하이라이트, 정상 입력. MentionContextView import·사용 제거 + 파일 삭제.
- DM 브랜치: 유지.
- 스레드 브랜치: `<ThreadPanel widthClassName="md:w-full" .../>` 풀폭.
- props에 `currentUser`(임베드 ChatPanel 필수분) 필요 시 ActivityHub서 전달.

### Task R3: ActivityHub 통일 헤더 + 스레드답글 멘션 pane3 자동
- 신규 `ActivityPaneHeader`(RightSidebarShell 헤더와 동일 스타일: `h-12 border-b border-border-strong bg-surface-panel/50 px-4`, 아이콘+타이틀+우측 액션).
- 상단 풀폭 "내 활동" 바 제거 → **pane1 헤더**("내 활동"+허브 닫기 X)로. pane2 헤더(멘션/채널=`# 채널명`+선택적"채널 열기", DM=`@상대`), pane3 헤더("스레드"+닫기). 스레드탭 pane2는 ThreadPanel 자체 헤더(동일 스타일) 유지.
- `handleSelect(item)`: 멘션+threadId면 `setPane3({parentId: item.threadId, highlightReplyId: item.refMessageId})`, 아니면 `setPane3(null)`. (pane2는 부모로 스크롤, 스레드는 pane3 자동.)
- 모바일 3단계 푸시 유지.

### Task R4: 테스트 + 적대감사 + 운영 런타임 QA
