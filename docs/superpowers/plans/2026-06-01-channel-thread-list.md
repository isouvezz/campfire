# 채널 쓰레드 목록 + 멘션→쓰레드 네비 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** 채널별 쓰레드 목록 우측 패널(최근 답글순·미읽음)을 추가하고, 멘션/쓰레드 알림 클릭 시 쓰레드 답글이 본문에 잘못 뜨던 버그를 고쳐 쓰레드가 열리고 해당 답글로 스크롤되게 한다.

**Architecture:** 기존 `RightSidebarShell`·`ThreadPanel`·`Message.threadId` 재사용. 신규 read-only API + UI + mentions API 필드 추가. 마이그레이션·신규 소켓 없음.

**Tech Stack:** Next.js 14 App Router, Prisma(groupBy), React, vitest + @testing-library + jsdom.

**Spec:** `docs/superpowers/specs/2026-06-01-channel-thread-list-design.md`

**검증:** 각 Task 끝에 `unset NODE_OPTIONS` 후 `pnpm --filter @campfire/web typecheck` / vitest. (이 환경은 stale NODE_OPTIONS로 node preload 에러가 나므로 모든 pnpm/git commit 전 `unset NODE_OPTIONS` 필수.)

**커밋:** commitlint가 대문자 라틴 시작 subject를 거부 → 한글 subject. body 줄 100자 이내.

---

## File Structure

**신규**
- `apps/web/src/app/api/v1/channels/[channelId]/threads/route.ts` — 채널 쓰레드 목록 GET.
- `apps/web/src/features/chat/lib/build-thread-list.ts` — groupBy+parent 머지 순수 함수.
- `apps/web/src/features/chat/lib/__tests__/build-thread-list.test.ts`
- `apps/web/src/features/chat/components/ThreadListPanel.tsx`
- `apps/web/src/features/chat/components/__tests__/ThreadListPanel.test.tsx`

**수정**
- `apps/web/src/features/chat/components/ChatPanel.tsx` — 헤더 토글 + 패널 렌더 + 미읽음 parentIds + 쓰레드 by-id 오픈.
- `apps/web/src/app/api/v1/mentions/route.ts` — DTO에 threadId.
- `apps/web/src/features/chat/components/NotificationInbox.tsx` — 멘션 클릭 parentMessageId 전달.
- `apps/web/src/app/api/v1/messages/[messageId]/thread/route.ts` — 응답에 parent 메시지 포함.
- `apps/web/src/features/chat/components/ThreadPanel.tsx` — parentMessageId로 열기 + highlightReplyId.
- `apps/web/src/components/layout/AppShell.tsx` — `?thread=`/`?msg=` 소비 → ChatPanel prop.

---

## Task 1: 쓰레드 목록 집계 순수 함수 `buildThreadList`

**Files:**
- Create: `apps/web/src/features/chat/lib/build-thread-list.ts`
- Test: `apps/web/src/features/chat/lib/__tests__/build-thread-list.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```ts
import { describe, it, expect } from 'vitest';
import { buildThreadList, type ThreadGroup, type ThreadParent } from '../build-thread-list';

const parents: ThreadParent[] = [
  { id: 'p1', content: '부모1', createdAt: '2026-06-01T00:00:00.000Z', author: { id: 'u1', name: 'A', avatarUrl: null } },
  { id: 'p2', content: '부모2', createdAt: '2026-06-01T01:00:00.000Z', author: { id: 'u2', name: 'B', avatarUrl: null } },
];

describe('buildThreadList', () => {
  it('groups 순서(최근 답글순)를 유지하고 답글수·마지막답글을 매핑한다', () => {
    const groups: ThreadGroup[] = [
      { threadId: 'p2', replyCount: 5, lastReplyAt: '2026-06-01T03:00:00.000Z' },
      { threadId: 'p1', replyCount: 2, lastReplyAt: '2026-06-01T02:00:00.000Z' },
    ];
    const out = buildThreadList(groups, parents);
    expect(out.map((t) => t.id)).toEqual(['p2', 'p1']);
    expect(out[0]).toMatchObject({ id: 'p2', replyCount: 5, lastReplyAt: '2026-06-01T03:00:00.000Z', content: '부모2' });
  });
  it('부모가 없는(삭제된) 그룹은 제외한다', () => {
    const groups: ThreadGroup[] = [
      { threadId: 'pX', replyCount: 1, lastReplyAt: '2026-06-01T05:00:00.000Z' },
      { threadId: 'p1', replyCount: 1, lastReplyAt: '2026-06-01T02:00:00.000Z' },
    ];
    const out = buildThreadList(groups, parents);
    expect(out.map((t) => t.id)).toEqual(['p1']);
  });
});
```

- [ ] **Step 2: 실패 확인** — `unset NODE_OPTIONS && pnpm --filter @campfire/web test -- build-thread-list` → FAIL.

- [ ] **Step 3: 구현** — `apps/web/src/features/chat/lib/build-thread-list.ts`:

```ts
export interface ThreadAuthor { id: string; name: string; avatarUrl: string | null; }
export interface ThreadParent { id: string; content: string; createdAt: string; author: ThreadAuthor; }
export interface ThreadGroup { threadId: string; replyCount: number; lastReplyAt: string; }
export interface ThreadListItem {
  id: string;
  content: string;
  author: ThreadAuthor;
  replyCount: number;
  lastReplyAt: string;
  createdAt: string;
}

/** groupBy 결과(최근 답글순) + 부모 메시지들을 머지. 부모 없는(삭제) 그룹은 제외, groups 순서 유지. */
export function buildThreadList(groups: ThreadGroup[], parents: ThreadParent[]): ThreadListItem[] {
  const byId = new Map(parents.map((p) => [p.id, p]));
  const out: ThreadListItem[] = [];
  for (const g of groups) {
    const p = byId.get(g.threadId);
    if (!p) continue;
    out.push({ id: p.id, content: p.content, author: p.author, replyCount: g.replyCount, lastReplyAt: g.lastReplyAt, createdAt: p.createdAt });
  }
  return out;
}
```

- [ ] **Step 4: 통과 확인** — `unset NODE_OPTIONS && pnpm --filter @campfire/web test -- build-thread-list` → PASS(2).

- [ ] **Step 5: 커밋**

```bash
cd /Users/simu/Documents/GitHub/campfire && unset NODE_OPTIONS
git add apps/web/src/features/chat/lib/build-thread-list.ts apps/web/src/features/chat/lib/__tests__/build-thread-list.test.ts
git commit -m "feat(web): 쓰레드 목록 집계 순수함수 buildThreadList"
```

---

## Task 2: 쓰레드 목록 API `GET /api/v1/channels/[channelId]/threads`

**Files:**
- Create: `apps/web/src/app/api/v1/channels/[channelId]/threads/route.ts`

> 권한 가드는 `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts`의 GET 패턴을 그대로 따른다(channel 조회 → enrollment 403 → `canAccessChannelContent` 403). 구현 subagent는 그 파일을 읽고 동일 가드를 복제할 것.

- [ ] **Step 1: 라우트 구현**

```ts
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { buildThreadList, type ThreadGroup, type ThreadParent } from '@/features/chat/lib/build-thread-list';

const THREAD_LIMIT = 50;

export const GET = withErrorHandler(async (_req: NextRequest, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { channelId } = await params;

  const channel = await prisma.channel.findUnique({ where: { id: channelId }, select: { classId: true, isPrivate: true } });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }
  const allowed = await canAccessChannelContent({
    channelId, userId: session.user.id, classId: channel.classId, enrollment, userRole: session.user.role,
  });
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No access' } }, { status: 403 });
  }

  // 답글(threadId != null)을 부모별로 묶어 최근 답글순 정렬 + 답글 수
  const grouped = await prisma.message.groupBy({
    by: ['threadId'],
    where: { channelId, threadId: { not: null }, deletedAt: null },
    _max: { createdAt: true },
    _count: { _all: true },
    orderBy: { _max: { createdAt: 'desc' } },
    take: THREAD_LIMIT,
  });

  const groups: ThreadGroup[] = grouped
    .filter((g) => g.threadId && g._max.createdAt)
    .map((g) => ({ threadId: g.threadId as string, replyCount: g._count._all, lastReplyAt: (g._max.createdAt as Date).toISOString() }));

  const parentRows = groups.length === 0 ? [] : await prisma.message.findMany({
    where: { id: { in: groups.map((g) => g.threadId) }, deletedAt: null },
    select: { id: true, content: true, createdAt: true, user: { select: { id: true, name: true, avatarUrl: true } } },
  });
  const parents: ThreadParent[] = parentRows.map((p) => ({
    id: p.id, content: p.content, createdAt: p.createdAt.toISOString(),
    author: { id: p.user.id, name: p.user.name, avatarUrl: p.user.avatarUrl },
  }));

  return NextResponse.json({ data: { threads: buildThreadList(groups, parents) } });
});
```

- [ ] **Step 2: 타입체크** — `unset NODE_OPTIONS && pnpm --filter @campfire/web typecheck` → 0 errors. (groupBy `orderBy: { _max: { createdAt: 'desc' } }`가 Prisma 버전에서 타입 에러 나면 `orderBy`를 제거하고 JS에서 `groups.sort((a,b)=> b.lastReplyAt.localeCompare(a.lastReplyAt))`로 대체 — 보고할 것.)

- [ ] **Step 3: 커밋**

```bash
cd /Users/simu/Documents/GitHub/campfire && unset NODE_OPTIONS
git add "apps/web/src/app/api/v1/channels/[channelId]/threads/route.ts"
git commit -m "feat(web): 채널 쓰레드 목록 API(최근 답글순 groupBy)"
```

---

## Task 3: `ThreadListPanel` 컴포넌트

**Files:**
- Create: `apps/web/src/features/chat/components/ThreadListPanel.tsx`
- Test: `apps/web/src/features/chat/components/__tests__/ThreadListPanel.test.tsx`

> `PinPanel.tsx`(이미 읽음)의 구조·로딩 스켈레톤·빈 상태·`RightSidebarShell`·`Avatar`·`MarkdownContent` 패턴을 미러한다. 상대시각은 `formatRelativeTime`(`../_lib`) 재사용.

- [ ] **Step 1: 컴포넌트 구현**

```tsx
'use client';

import { useCallback, useEffect, useState } from 'react';
import { MessagesSquare } from 'lucide-react';
import { MarkdownContent } from './MarkdownContent';
import { RightSidebarShell } from './RightSidebarShell';
import { Avatar } from '@/components/ui/Avatar';
import { formatRelativeTime } from './_lib';
import type { ThreadListItem } from '../lib/build-thread-list';

interface ThreadListPanelProps {
  channelId: string;
  isOpen: boolean;
  onClose: () => void;
  /** 미읽음(새 답글) 점 표시할 부모 메시지 id 집합. */
  unreadParentIds: Set<string>;
  /** row 클릭 → 해당 쓰레드 열기(부모 id). */
  onOpenThread: (parentId: string) => void;
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  onGroupMentionClick?: (slug: string, e: React.MouseEvent) => void;
}

export function ThreadListPanel({ channelId, isOpen, onClose, unreadParentIds, onOpenThread, onUserMentionClick, onGroupMentionClick }: ThreadListPanelProps) {
  const [threads, setThreads] = useState<ThreadListItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(false);

  const fetchThreads = useCallback(async () => {
    setIsLoading(true);
    setError(false);
    try {
      const res = await fetch(`/api/v1/channels/${channelId}/threads`);
      if (res.ok) {
        const json = await res.json() as { data: { threads: ThreadListItem[] } };
        setThreads(json.data.threads);
      } else { setError(true); }
    } catch { setError(true); }
    setIsLoading(false);
  }, [channelId]);

  useEffect(() => { if (isOpen) void fetchThreads(); }, [isOpen, fetchThreads]);

  // 새 답글 시 갱신 — ThreadPanel이 발행하는 thread-replied CustomEvent(채널 일치) 수신.
  useEffect(() => {
    if (!isOpen) return;
    function onReplied(e: Event) {
      const detail = (e as CustomEvent).detail as { channelId?: string } | undefined;
      if (!detail?.channelId || detail.channelId === channelId) void fetchThreads();
    }
    window.addEventListener('thread-replied', onReplied);
    return () => window.removeEventListener('thread-replied', onReplied);
  }, [isOpen, channelId, fetchThreads]);

  if (!isOpen) return null;

  return (
    <RightSidebarShell icon={<MessagesSquare size={14} />} title="쓰레드" count={threads.length} onClose={onClose} closeLabel="쓰레드 목록 닫기">
      {isLoading && (
        <div className="space-y-0">
          {[1, 2, 3].map((i) => (
            <div key={i} className="animate-pulse border-b border-[#202225]/50 px-4 py-3">
              <div className="flex items-center gap-2">
                <div className="h-6 w-6 rounded-full bg-zinc-700/50" />
                <div className="h-3 w-20 rounded bg-zinc-700/50" />
              </div>
              <div className="mt-2 h-3 w-full rounded bg-zinc-700/30" />
            </div>
          ))}
        </div>
      )}
      {!isLoading && error && (
        <div className="flex flex-col items-center justify-center py-12 text-zinc-500">
          <p className="text-sm">쓰레드를 불러오지 못했습니다</p>
          <button onClick={() => void fetchThreads()} className="mt-3 rounded-md bg-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-600">다시 시도</button>
        </div>
      )}
      {!isLoading && !error && threads.length === 0 && (
        <div className="flex flex-col items-center justify-center py-12 text-zinc-500">
          <MessagesSquare size={32} className="mb-3 opacity-30" />
          <p className="text-sm font-medium">아직 쓰레드가 없습니다</p>
          <p className="mt-1 text-xs text-zinc-600">메시지에 답글을 달면 쓰레드가 생깁니다</p>
        </div>
      )}
      {threads.map((t) => {
        const unread = unreadParentIds.has(t.id);
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onOpenThread(t.id)}
            className="block w-full border-b border-[#202225]/50 px-4 py-3 text-left transition-colors duration-150 hover:bg-[#35373c]"
          >
            <div className="flex items-center gap-2">
              <Avatar userId={t.author.id} name={t.author.name} avatarUrl={t.author.avatarUrl} size="sm" />
              <span className="truncate text-sm font-medium text-orange-400">{t.author.name}</span>
              <span className="ml-auto shrink-0 text-[10px] text-zinc-600">{formatRelativeTime(t.lastReplyAt)}</span>
            </div>
            <div className="mt-1.5 line-clamp-2 text-sm text-zinc-300">
              <MarkdownContent content={t.content} onUserMentionClick={onUserMentionClick} onGroupMentionClick={onGroupMentionClick} />
            </div>
            <div className="mt-1.5 flex items-center gap-2 text-[11px] text-zinc-500">
              {unread && <span className="h-1.5 w-1.5 rounded-full bg-orange-500" aria-label="새 답글" />}
              <span>답글 {t.replyCount}</span>
            </div>
          </button>
        );
      })}
    </RightSidebarShell>
  );
}
```

- [ ] **Step 2: 테스트 작성 + 통과** — `apps/web/src/features/chat/components/__tests__/ThreadListPanel.test.tsx`:
  - `fetch` 모킹으로 threads 2건 반환 → 렌더에 작성자명·`답글 N` 노출, `unreadParentIds`에 든 row만 "새 답글" aria 표시, row 클릭 시 `onOpenThread(id)` 호출. 빈 배열 → "아직 쓰레드가 없습니다".
  - 기존 `PinPanel`/`NotificationInbox` 테스트 파일이 있으면 그 모킹·렌더 패턴을 따른다(jsdom + @testing-library).
  - Run: `unset NODE_OPTIONS && pnpm --filter @campfire/web test -- ThreadListPanel` → PASS.

- [ ] **Step 3: 커밋**

```bash
cd /Users/simu/Documents/GitHub/campfire && unset NODE_OPTIONS
git add apps/web/src/features/chat/components/ThreadListPanel.tsx apps/web/src/features/chat/components/__tests__/ThreadListPanel.test.tsx
git commit -m "feat(web): 쓰레드 목록 패널 ThreadListPanel"
```

---

## Task 4: ChatPanel 통합 — 헤더 토글 + 패널 렌더 + 미읽음

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`

> ChatPanel은 큰 파일이다. 구현 subagent는 다음 지점을 읽고 패턴을 맞춘다: 우측 패널 state(`isPinPanelOpen`/`isMemberPanelOpen`/`isMentionInboxOpen`, line ~94-96), 헤더의 패널 토글 버튼들(고정 메시지·알림·멤버 — `Pin`/`AtSign`/멤버 아이콘 버튼, 대략 line 340-560), `handleOpenThread`(메시지 답글 버튼 핸들러), 패널 렌더 영역(`PinPanel`/`NotificationInbox`/`ThreadPanel` JSX), `threadNotifications` prop(line 67).

- [ ] **Step 1: state + 미읽음 집합**
  `const [isThreadListOpen, setIsThreadListOpen] = useState(false);` 추가.
  미읽음 parentId 집합(컴포넌트 본문, threadNotifications에서):
  ```tsx
  const unreadThreadParentIds = useMemo(
    () => new Set(threadNotifications.filter((n) => !n.isRead).map((n) => n.parentMessageId)),
    [threadNotifications],
  );
  ```
  (`useMemo` import 확인.)

- [ ] **Step 2: 헤더 토글 버튼**
  고정 메시지 토글 버튼 옆에 "쓰레드" 버튼 추가. 기존 버튼의 className/스타일을 그대로 복사하고 아이콘만 `MessagesSquare`(lucide), 클릭 시:
  ```tsx
  onClick={() => {
    setIsThreadListOpen((v) => !v);
    setIsPinPanelOpen(false); setIsMemberPanelOpen(false); setIsMentionInboxOpen(false); setThreadMessage(null);
  }}
  title="쓰레드" aria-label="쓰레드 목록"
  ```
  그리고 다른 패널 토글들(핀·알림·멤버)의 onClick에도 `setIsThreadListOpen(false);`를 추가(상호배제 일관). `MessagesSquare`를 lucide import에 추가.

- [ ] **Step 3: 패널 렌더**
  `PinPanel` 렌더 옆에 추가:
  ```tsx
  <ThreadListPanel
    channelId={channelId}
    isOpen={isThreadListOpen}
    onClose={() => setIsThreadListOpen(false)}
    unreadParentIds={unreadThreadParentIds}
    onOpenThread={(parentId) => { setIsThreadListOpen(false); openThreadById(parentId); }}
    onUserMentionClick={...기존 핀패널과 동일 핸들러...}
    onGroupMentionClick={...동일...}
  />
  ```
  `openThreadById`는 Task 6에서 추가하는 헬퍼(부모가 로드돼 있으면 그 MessageDto로, 아니면 by-id 오픈). Task 6 완료 전까지는 임시로 `const parent = messages.find((m) => m.id === parentId); if (parent) handleOpenThread(parent);`로 두고, Task 6에서 by-id 폴백을 붙인다. import: `import { ThreadListPanel } from './ThreadListPanel';`

- [ ] **Step 4: 타입체크** — `unset NODE_OPTIONS && pnpm --filter @campfire/web typecheck` → 0 errors.

- [ ] **Step 5: 커밋**

```bash
cd /Users/simu/Documents/GitHub/campfire && unset NODE_OPTIONS
git add apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "feat(web): ChatPanel 쓰레드 목록 패널 토글·렌더·미읽음 연동"
```

---

## Task 5: mentions API에 threadId 추가

**Files:**
- Modify: `apps/web/src/app/api/v1/mentions/route.ts`

- [ ] **Step 1: 구현**
  - userMentions `include`에 메시지 `threadId`가 기본 포함되지 않으므로, `include`를 유지하되 매핑 시 `m.threadId`를 쓰려면 select가 필요. 가장 단순히: `userMentions` 쿼리에 `select`로 명시하지 말고, 매핑에서 `threadId: m.threadId`를 추가(findMany는 기본 스칼라 전부 포함하므로 `m.threadId` 사용 가능). 확인: 현재 `include`만 있고 `select` 없음 → 스칼라 전부 포함 → `m.threadId` 접근 가능.
  - 그룹 멘션: `n.message`의 `select`에 `threadId: true` 추가.
  - `MentionItem` 타입에 `threadId: string | null` 추가.
  - `userItems` 매핑에 `threadId: m.threadId`, `groupItems` 매핑에 `threadId: n.message.threadId` 추가.

- [ ] **Step 2: 타입체크** — `unset NODE_OPTIONS && pnpm --filter @campfire/web typecheck` → 0 errors.

- [ ] **Step 3: 커밋**

```bash
cd /Users/simu/Documents/GitHub/campfire && unset NODE_OPTIONS
git add "apps/web/src/app/api/v1/mentions/route.ts"
git commit -m "feat(web): 멘션 API 응답에 threadId 추가(쓰레드 네비용)"
```

---

## Task 6: thread GET 응답에 parent 포함 + ThreadPanel by-id 오픈 + highlightReplyId

**Files:**
- Modify: `apps/web/src/app/api/v1/messages/[messageId]/thread/route.ts`
- Modify: `apps/web/src/features/chat/components/ThreadPanel.tsx`
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx` (openThreadById 헬퍼)

> 목적: 멘션/알림에서 부모 id만 알 때도 쓰레드를 열 수 있게 한다. 현재 ThreadPanel은 `parentMessage: MessageDto` prop을 요구하고, thread GET은 parent를 응답에 안 준다.

- [ ] **Step 1: thread GET이 parent MessageDto 반환**
  `thread/route.ts` GET에서 `parent` 조회 select를 메시지 직렬화에 필요한 필드로 확장하고(작성자·content·createdAt·updatedAt·attachments·reactions 등 — 같은 라우트가 replies를 직렬화하는 형태와 동일하게), 응답 객체에 `parent` 필드를 추가한다(기존 `replies`/`hasMore`/`replyCount`는 유지). 구현 subagent는 이 라우트의 replies 직렬화 코드를 읽고 parent도 같은 DTO 형태로 직렬화한다.

- [ ] **Step 2: ThreadPanel이 parentMessageId로 열기 가능**
  `ThreadPanelProps`를 `parentMessage?: MessageDto`(옵셔널)로 바꾸고 `parentMessageId?: string`를 추가. parentMessage가 없고 parentMessageId가 있으면, 답글 fetch(`/api/v1/messages/{id}/thread`)가 반환하는 `parent`로 헤더를 렌더(상태로 보관). 둘 다 없으면 렌더 안 함. 또한 `highlightReplyId?: string` prop 추가 — 답글 목록 로드 후 해당 id 답글로 스크롤 + 일시 하이라이트(메인 `MessageList`의 targetMessageId 하이라이트 패턴을 참고; 간단히 `ref` + `scrollIntoView` + 1.5s 배경 강조 className 토글).
  (parentMessage가 주어지는 기존 호출부 호환 유지.)

- [ ] **Step 3: ChatPanel `openThreadById`**
  ```tsx
  function openThreadById(parentId: string, highlightReplyId?: string) {
    const loaded = messages.find((m) => m.id === parentId);
    if (loaded) { setThreadMessage(loaded); setThreadHighlightReplyId(highlightReplyId ?? null); return; }
    // 로드 안 됨 → id로 연다(ThreadPanel이 parent를 fetch).
    setThreadByIdTarget({ parentId, highlightReplyId: highlightReplyId ?? null });
  }
  ```
  state 2개 추가: `threadHighlightReplyId`, `threadByIdTarget`({parentId, highlightReplyId}|null). ThreadPanel 렌더를 분기: `threadMessage`가 있으면 `parentMessage={threadMessage}`로, 아니면 `threadByIdTarget`가 있으면 `parentMessageId={threadByIdTarget.parentId}`로 렌더. 둘 다 `highlightReplyId` 전달. Task 4의 임시 `onOpenThread`를 `openThreadById`로 교체.

- [ ] **Step 4: 타입체크 + 기존 thread 테스트** — `unset NODE_OPTIONS && pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test -- thread` → 0 errors, 기존 통과 유지(깨지면 응답 형태 변경에 맞춰 mock 갱신, 단 의미 변경 금지).

- [ ] **Step 5: 커밋**

```bash
cd /Users/simu/Documents/GitHub/campfire && unset NODE_OPTIONS
git add "apps/web/src/app/api/v1/messages/[messageId]/thread/route.ts" apps/web/src/features/chat/components/ThreadPanel.tsx apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "feat(web): 쓰레드 부모 id로 열기 + 답글 하이라이트(thread 응답에 parent 포함)"
```

---

## Task 7: 멘션/알림 클릭 → 쓰레드 열기 배선

**Files:**
- Modify: `apps/web/src/features/chat/components/NotificationInbox.tsx`
- Modify: `apps/web/src/components/layout/AppShell.tsx`
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`

> 목적: 멘션/쓰레드 알림 클릭 시 `parentMessageId`를 끝까지 전달해 쓰레드를 열고 답글로 스크롤. 현재 `NotificationInbox`는 멘션 클릭에 parentMessageId를 안 넘기고, AppShell은 `?thread=`를 소비하지 않는다.

- [ ] **Step 1: NotificationInbox — 멘션에 threadId 전달**
  `MentionItem`에 `threadId?: string | null` 추가(서버가 이미 내려줌). 멘션 클릭 핸들러를:
  ```tsx
  onNavigate?.(m.channelId, m.id, m.threadId ?? undefined);
  ```
  (스레드 알림 클릭은 이미 `onNavigate(n.channelId, n.messageId, n.parentMessageId)` 사용 — 변경 없음.)

- [ ] **Step 2: 배선 경로 결정 + 구현**
  `onMentionNavigate(channelId, messageId, parentMessageId?)`가 ChatPanel prop으로 들어오고, AppShell이 이를 제공한다. 구현 subagent는 AppShell에서 `onMentionNavigate` 정의와 ChatPanel `targetMessageId` 주입 경로를 읽고, `parentMessageId`가 있을 때:
  - 같은 채널이면 ChatPanel에 "열 쓰레드"를 알린다 → ChatPanel이 `openThreadById(parentMessageId, messageId)` 호출.
  - 다른 채널이면 채널 이동 후(기존 `targetMessageId` 경로처럼) 도착 시 동일 처리.
  구현 방식은 기존 `targetMessageId` 흐름과 대칭으로: AppShell이 `pendingThread: { channelId, parentMessageId, replyId } | null` 상태를 두고 ChatPanel에 `openThread={pendingThread?.channelId === channelId ? { parentId, replyId } : null}` prop으로 전달. ChatPanel은 `useEffect`로 `openThread` 변화 시 `openThreadById(parentId, replyId)` 호출 후 1회 소비(상위 콜백으로 클리어 또는 내부 ref 가드).
  - 추가로 `useThreadReplyNotifications.navigateToReply`(Task 자료에서 `?thread=` push)도 같은 채널 내 즉시 열림을 위해, AppShell이 `?thread=`/`?msg=` searchParam을 읽어 `pendingThread`를 세팅하는 경로를 함께 지원(다른 페이지에서 진입 시). 구현 subagent가 AppShell의 searchParams 사용처를 읽고 최소 침습으로 배선.

- [ ] **Step 3: 타입체크** — `unset NODE_OPTIONS && pnpm --filter @campfire/web typecheck` → 0 errors.

- [ ] **Step 4: NotificationInbox 테스트(있으면) 갱신/추가**
  멘션 클릭이 `onNavigate`에 세 번째 인자(parentMessageId)를 전달하는지, threadId 없는 일반 멘션은 undefined인지 단위 테스트. `unset NODE_OPTIONS && pnpm --filter @campfire/web test -- NotificationInbox`.

- [ ] **Step 5: 커밋**

```bash
cd /Users/simu/Documents/GitHub/campfire && unset NODE_OPTIONS
git add apps/web/src/features/chat/components/NotificationInbox.tsx apps/web/src/components/layout/AppShell.tsx apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "feat(web): 멘션·쓰레드 알림 클릭 시 쓰레드 열고 답글 하이라이트"
```

---

## Task 8: 전체 검증

- [ ] **Step 1** — `unset NODE_OPTIONS && pnpm --filter @campfire/web typecheck` → 0 errors.
- [ ] **Step 2** — `unset NODE_OPTIONS && pnpm --filter @campfire/web test -- build-thread-list ThreadListPanel thread mentions NotificationInbox` → 모두 PASS(사전 존재 실패 useClassRoom·api integration·thread attachment 등은 무관).
- [ ] **Step 3** — 변경 요약 + 배포 후 런타임 QA 항목 보고: ① 헤더 쓰레드 버튼 → 목록(최근 답글순)·미읽음 점·클릭→쓰레드 열림, ② 내 알림에서 쓰레드 답글 멘션 클릭 → 쓰레드 열리고 답글 하이라이트, ③ 일반 멘션 클릭 → 기존 본문 스크롤 유지, ④ 비공개 채널 403.

---

## Self-Review 메모

- **Spec 커버리지**: 목록 API(T2)·집계(T1)·패널(T3)·ChatPanel 토글/미읽음(T4)·mentions threadId(T5)·thread parent+highlight(T6)·네비 배선(T7) — 전부 매핑.
- **타입 일관성**: `ThreadListItem`(build-thread-list) — API·패널·ChatPanel 동일. `threadId`(string|null) — mentions DTO·NotificationInbox 동일. `openThreadById(parentId, highlightReplyId?)` — T4 임시→T6 확정→T7 호출 일관.
- **Review Gate**: 없음(마이그레이션·소켓·LiveKit·NextAuth 미수정).
- **위험 지점**: Prisma groupBy `orderBy:_max` 타입(대체 경로 명시), ThreadPanel by-id 리팩터(기존 prop 호환 유지), AppShell 배선(기존 targetMessageId 흐름 대칭) — 각 Task에 폴백/지침 명시.
