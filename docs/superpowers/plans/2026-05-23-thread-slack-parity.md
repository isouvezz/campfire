# 스레드 슬랙화(Slack parity) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 스레드 답글을 메인 채팅과 동일한 빌딩블록(ChatInput 컴포저 + 아바타·프로필 팝업·마크다운·첨부·리액션)으로 재구성하고, 부모 메시지에 슬랙형 스레드 요약을 붙인다.

**Architecture:** 답글은 `threadId`를 가진 Message(스키마 변경 없음). 답글 작성은 메인 컴포저 `ChatInput`을 콜백으로 재사용, 답글 표시는 `Avatar`/`ClickableUser`/`MarkdownContent`/`FileAttachment`/`ReactionBar`를 재사용. 실시간은 **기존 `chat:thread:replied` 소켓 이벤트 → `thread-replied` window 이벤트 → 패널 refetch** 경로를 그대로 쓰고 10초 폴링만 제거(새 소켓 이벤트 미도입 — 코어 핸들러·Review Gate 미접촉).

**Tech Stack:** TypeScript strict, Next.js App Router API Routes, Prisma, React + Tailwind, tiptap(ChatInput), vitest + @testing-library/react.

**Spec:** `docs/superpowers/specs/2026-05-23-thread-slack-parity-design.md`

> **스펙과의 차이(정제):** 스펙 D1/D2는 신규 소켓 이벤트 `chat:thread:reply:created`로 append를 제안했으나, 기존 `chat:thread:replied` 경로가 이미 패널 refetch를 유발하므로 **새 이벤트 없이 폴링 제거 + 기존 refetch 경로 사용**으로 단순화한다. 실시간(폴링 제거)·신규 답글 즉시 반영 목표는 동일하게 충족된다.

---

## File Structure

**수정**
- `packages/shared/src/contracts/index.ts` — `MessageDto`에 thread 요약 필드 2개
- `apps/web/src/app/api/v1/messages/[messageId]/thread/route.ts` — GET 답글/부모 DTO에 reactions·attachments·userRole; POST attachments 수용
- `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` — GET 응답에 thread 요약(participants·lastReplyAt) 배치 집계
- `apps/web/src/app/api/v1/channels/[channelId]/messages/[messageId]/context/route.ts` — 동일 thread 요약 배치 집계
- `apps/web/src/features/chat/components/ThreadPanel.tsx` — 전면 재작성(컴포저·리치 답글 행·실시간·폴링 제거)
- `apps/web/src/features/chat/components/ChatPanel.tsx` — ThreadPanel에 신규 props 전달
- `apps/web/src/features/chat/components/MessageList.tsx` — 부모 스레드 요약 렌더

**생성(테스트)**
- `apps/web/src/app/api/v1/messages/[messageId]/thread/__tests__/route.test.ts`
- `apps/web/src/features/chat/components/ThreadPanel.test.tsx`

---

## Task 1: MessageDto 스레드 요약 필드 (shared)

**Files:**
- Modify: `packages/shared/src/contracts/index.ts` (`MessageDto`, line ~55-71)

- [ ] **Step 1: 필드 추가**

`MessageDto`에서 `pinnedAt?: string | null;` 다음에 추가:
```ts
  /** 스레드 마지막 답글 시각(ISO). 답글 없으면 미포함/null. */
  threadLastReplyAt?: string | null;
  /** 스레드 참여자(중복 제거, 최대 3명) — 부모 요약 아바타용. */
  threadParticipants?: { id: string; name: string; avatarUrl?: string | null }[];
```

- [ ] **Step 2: 타입 확인**

Run: `pnpm --filter @campfire/shared typecheck`
Expected: 성공

- [ ] **Step 3: 커밋**

```bash
git add packages/shared/src/contracts/index.ts
git commit -m "feat(shared): MessageDto에 스레드 요약 필드(threadLastReplyAt, threadParticipants) 추가"
```

---

## Task 2: Thread GET — 답글/부모 DTO 강화 (reactions·attachments·userRole)

**Files:**
- Modify: `apps/web/src/app/api/v1/messages/[messageId]/thread/route.ts` (GET, line ~51-87)
- Test: `apps/web/src/app/api/v1/messages/[messageId]/thread/__tests__/route.test.ts`

현재 GET 답글 DTO는 `id/userName/avatar/content/timestamps`만 반환. 메인 messages 라우트와 동일하게 reactions(집계)·attachments·userRole(클래스 역할)을 추가한다.

- [ ] **Step 1: 실패 테스트 작성**

`apps/web/src/app/api/v1/messages/[messageId]/thread/__tests__/route.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma, mockEmitter } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    message: { findUnique: vi.fn(), findMany: vi.fn(), count: vi.fn(), create: vi.fn() },
    enrollment: { findUnique: vi.fn(), findMany: vi.fn() },
    channelMember: { findUnique: vi.fn() },
    channel: { findUnique: vi.fn() },
    notification: { create: vi.fn() },
    $transaction: vi.fn(async (arr: unknown[]) => arr),
  },
  mockEmitter: { to: vi.fn(() => ({ emit: vi.fn() })) },
}));

vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/socket-emitter', () => ({ getEmitter: vi.fn(async () => mockEmitter) }));
vi.mock('@/lib/notification-recipients', () => ({ computeThreadReplyRecipients: vi.fn(async () => []) }));

import { GET, POST } from '../route';

function ctx() { return { params: Promise.resolve({ messageId: 'parent-1' }) }; }

describe('GET /api/v1/messages/:messageId/thread', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'USER' } });
    mockPrisma.message.findUnique.mockResolvedValue({ channelId: 'ch-1', channel: { classId: 'c-1', isPrivate: false } });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ userId: 'u-1', classId: 'c-1', role: 'STUDENT' });
    mockPrisma.message.count.mockResolvedValue(1);
    mockPrisma.enrollment.findMany.mockResolvedValue([{ userId: 'r-1', role: 'INSTRUCTOR' }]);
  });

  it('답글 DTO에 reactions·attachments·userRole 포함', async () => {
    mockPrisma.message.findMany.mockResolvedValue([{
      id: 'reply-1', channelId: 'ch-1', threadId: 'parent-1',
      content: '답글', createdAt: new Date('2026-05-23T00:00:00Z'), updatedAt: new Date('2026-05-23T00:00:00Z'),
      user: { id: 'r-1', name: '강사', avatarUrl: null },
      attachments: [{ id: 'a-1', fileName: 'f.png', fileSize: 10, mimeType: 'image/png', url: 'http://x/f.png' }],
      reactions: [{ emoji: '👍', userId: 'u-2', user: { name: '학생' } }],
    }]);
    const res = await GET(new Request('http://localhost/api/v1/messages/parent-1/thread'), ctx());
    expect(res.status).toBe(200);
    const json = await res.json();
    const reply = json.data[0];
    expect(reply.userRole).toBe('INSTRUCTOR');
    expect(reply.attachments).toHaveLength(1);
    expect(reply.reactions[0]).toMatchObject({ emoji: '👍', count: 1 });
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test thread/__tests__/route`
Expected: FAIL — userRole/attachments/reactions 미포함

- [ ] **Step 3: GET 강화 구현**

`thread/route.ts` GET에서 replies 쿼리의 `include`(line ~56)를 다음으로 교체:
```ts
    include: {
      user: { select: { id: true, name: true, avatarUrl: true } },
      attachments: { select: { id: true, fileName: true, fileSize: true, mimeType: true, url: true } },
      reactions: { select: { emoji: true, userId: true, user: { select: { name: true } } } },
    },
```
부모 메시지 조회(line ~24-27 `parent`)에 `classId`가 이미 있음. 답글 작성자 역할 배치 조회 + reaction 집계 후 DTO 매핑(line ~68-78 `data: items.map(...)`)을 다음으로 교체:
```ts
  // 작성자 클래스 역할 배치 조회 (이름 색상용)
  const replyUserIds = [...new Set(items.map((m) => m.user.id))];
  const roleMap = new Map<string, string>();
  if (parent.channel.classId && replyUserIds.length > 0) {
    const ens = await prisma.enrollment.findMany({
      where: { classId: parent.channel.classId, userId: { in: replyUserIds } },
      select: { userId: true, role: true },
    });
    for (const e of ens) roleMap.set(e.userId, e.role);
  }

  const data = items.map((m) => {
    const reactionMap = new Map<string, { count: number; users: string[]; reacted: boolean }>();
    for (const r of m.reactions) {
      const entry = reactionMap.get(r.emoji) ?? { count: 0, users: [], reacted: false };
      entry.count++;
      entry.users.push(r.user.name);
      if (r.userId === session.user.id) entry.reacted = true;
      reactionMap.set(r.emoji, entry);
    }
    const reactions = Array.from(reactionMap.entries()).map(([emoji, info]) => ({
      emoji, count: info.count, users: info.users, reacted: info.reacted,
    }));
    return {
      id: m.id,
      channelId: m.channelId,
      threadId: m.threadId,
      userId: m.user.id,
      userName: m.user.name,
      userAvatarUrl: m.user.avatarUrl,
      userRole: roleMap.get(m.user.id) ?? null,
      content: m.content,
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
      attachments: m.attachments,
      reactions,
    };
  });
```
그리고 `return NextResponse.json({ data: items.map(...), meta: {...} })`를 `return NextResponse.json({ data, meta: {...} })`로 수정(이미 위에서 `data` 계산).

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test thread/__tests__/route`
Expected: PASS. 또한 `pnpm --filter @campfire/web typecheck` 성공.

- [ ] **Step 5: 커밋**

```bash
git add "apps/web/src/app/api/v1/messages/[messageId]/thread/route.ts" "apps/web/src/app/api/v1/messages/[messageId]/thread/__tests__/route.test.ts"
git commit -m "feat(chat): 스레드 답글 응답에 리액션·첨부·역할 추가"
```

---

## Task 3: Thread POST — 첨부 수용

**Files:**
- Modify: `apps/web/src/app/api/v1/messages/[messageId]/thread/route.ts` (POST, line ~90-218)
- Test: 같은 `__tests__/route.test.ts`에 케이스 추가

본문 메시지처럼 `attachments[]`를 받아 Message에 생성한다.

- [ ] **Step 1: 실패 테스트 추가**

위 테스트 파일의 `describe`에 POST 블록 추가:
```ts
describe('POST /api/v1/messages/:messageId/thread', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', name: '나', role: 'USER' } });
    mockPrisma.message.findUnique.mockResolvedValue({ id: 'parent-1', channelId: 'ch-1', user: { name: '부모작성자' } });
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'c-1', type: 'TEXT', name: 'general', isPrivate: false, allowManagerBypass: false });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
  });

  it('attachments를 저장하고 201 반환', async () => {
    mockPrisma.message.create.mockResolvedValue({
      id: 'reply-1', channelId: 'ch-1', threadId: 'parent-1', content: '첨부답글',
      createdAt: new Date(), updatedAt: new Date(),
      user: { id: 'u-1', name: '나', avatarUrl: null },
      attachments: [{ id: 'a-1', fileName: 'f.png', fileSize: 10, mimeType: 'image/png', url: 'http://x/f.png' }],
    });
    const req = new Request('http://localhost/api/v1/messages/parent-1/thread', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: '첨부답글', attachments: [{ fileName: 'f.png', fileSize: 10, mimeType: 'image/png', url: 'http://x/f.png' }] }),
    });
    const res = await POST(req, ctx());
    expect(res.status).toBe(201);
    const createArg = mockPrisma.message.create.mock.calls[0][0];
    expect(createArg.data.attachments).toBeDefined();
    const json = await res.json();
    expect(json.data.attachments).toHaveLength(1);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test thread/__tests__/route`
Expected: FAIL — attachments 미저장

- [ ] **Step 3: POST 구현**

`thread/route.ts` POST의 body 파싱(line ~97)을 확장:
```ts
  const body = (await req.json()) as { content?: string; attachments?: { fileName: string; fileSize: number; mimeType: string; url: string }[] };
```
첨부 검증 — `const reply = await prisma.message.create(...)` 직전에 추가:
```ts
  const rawAttachments = body.attachments;
  const attachmentData = rawAttachments?.map((a) => {
    try { new URL(a.url); } catch { return null; }
    return {
      fileName: String(a.fileName ?? '').slice(0, 255),
      fileSize: Math.max(Number(a.fileSize) || 0, 0),
      mimeType: String(a.mimeType ?? 'application/octet-stream').slice(0, 127),
      url: a.url,
    };
  }).filter((a): a is NonNullable<typeof a> => a !== null);
```
`prisma.message.create`의 `data`/`include`(line ~149-157)를 다음으로 교체:
```ts
  const reply = await prisma.message.create({
    data: {
      channelId: parent.channelId,
      userId: session.user.id,
      threadId: parent.id,
      content: body.content,
      ...(attachmentData && attachmentData.length > 0 ? {
        attachments: { create: attachmentData.map((a) => ({ fileName: a.fileName, fileSize: a.fileSize, mimeType: a.mimeType, url: a.url })) },
      } : {}),
    },
    include: {
      user: { select: { id: true, name: true, avatarUrl: true } },
      attachments: { select: { id: true, fileName: true, fileSize: true, mimeType: true, url: true } },
    },
  });
```
응답 DTO(line ~205-217)에 attachments 추가:
```ts
  return NextResponse.json({
    data: {
      id: reply.id,
      channelId: reply.channelId,
      threadId: reply.threadId,
      userId: reply.user.id,
      userName: reply.user.name,
      userAvatarUrl: reply.user.avatarUrl,
      content: reply.content,
      createdAt: reply.createdAt.toISOString(),
      updatedAt: reply.updatedAt.toISOString(),
      attachments: reply.attachments,
      reactions: [],
    },
  }, { status: 201 });
```

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test thread/__tests__/route` → PASS. `pnpm --filter @campfire/web typecheck` 성공.

- [ ] **Step 5: 커밋**

```bash
git add "apps/web/src/app/api/v1/messages/[messageId]/thread/route.ts" "apps/web/src/app/api/v1/messages/[messageId]/thread/__tests__/route.test.ts"
git commit -m "feat(chat): 스레드 답글에 첨부파일 작성 지원"
```

---

## Task 4: 메시지 응답에 스레드 요약 배치 집계 (API)

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` (GET, line ~49-105)
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/[messageId]/context/route.ts` (line ~98-125)

로드된 메시지들의 답글 참여자(distinct, 최대 3)·마지막 답글 시각을 1쿼리로 집계해 DTO에 매핑(N+1 회피).

- [ ] **Step 1: 목록 라우트 — 집계 + 매핑**

`messages/route.ts` GET에서 `const data = items.map(...)` 직전에 추가:
```ts
  // 스레드 요약 배치: 로드된 메시지의 답글 참여자·마지막 답글 시각
  const parentIds = items.map((m) => m.id);
  const threadSummary = new Map<string, { lastReplyAt: string; participants: { id: string; name: string; avatarUrl: string | null }[] }>();
  if (parentIds.length > 0) {
    const replies = await prisma.message.findMany({
      where: { threadId: { in: parentIds }, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { threadId: true, createdAt: true, user: { select: { id: true, name: true, avatarUrl: true } } },
    });
    for (const r of replies) {
      if (!r.threadId) continue;
      const cur = threadSummary.get(r.threadId) ?? { lastReplyAt: '', participants: [] };
      cur.lastReplyAt = r.createdAt.toISOString();
      if (cur.participants.length < 3 && !cur.participants.some((p) => p.id === r.user.id)) {
        cur.participants.push({ id: r.user.id, name: r.user.name, avatarUrl: r.user.avatarUrl });
      }
      threadSummary.set(r.threadId, cur);
    }
  }
```
그리고 `data` 매핑 반환 객체에서 `reactions,` 다음(또는 `pinnedAt` 다음)에 추가:
```ts
      threadLastReplyAt: threadSummary.get(m.id)?.lastReplyAt ?? null,
      threadParticipants: threadSummary.get(m.id)?.participants ?? [],
```

- [ ] **Step 2: context 라우트 — 동일 집계**

`context/route.ts`에서 `const data = all.map(...)` 직전에 동일 블록 추가(단 `parentIds = all.map((m) => m.id)`), 그리고 매핑 반환 객체 `reactions,` 다음에 동일 두 필드 추가.

- [ ] **Step 3: 타입 확인**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 성공 (MessageDto에 필드 존재)

- [ ] **Step 4: 커밋**

```bash
git add "apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts" "apps/web/src/app/api/v1/channels/[channelId]/messages/[messageId]/context/route.ts"
git commit -m "feat(chat): 메시지 응답에 스레드 요약(참여자·마지막 답글) 배치 집계"
```

---

## Task 5: ThreadPanel 전면 재작성 (컴포저·리치 답글·실시간)

**Files:**
- Modify(전면 교체): `apps/web/src/features/chat/components/ThreadPanel.tsx`

`ChatInput` 컴포저 재사용 + 답글 행을 메인과 동일 프리미티브로 구성 + 실시간 refetch(폴링 제거). 재사용 컴포넌트 시그니처: `Avatar({userId,name,avatarUrl,size})`, `ClickableUser({userId,userName,userAvatarUrl,userStatus,currentUserId,onSendDM,onMention})`, `MarkdownContent({content,onUserMentionClick,onGroupMentionClick})`, `FileAttachment({attachment})`, `ReactionBar({messageId,initialReactions})`, `EmojiPickerButton({onSelect})`, `ChatInput({onSend,onTyping,disabled,classId,channelId,channelName,channelType})`.

- [ ] **Step 1: 파일 전체 교체**

`apps/web/src/features/chat/components/ThreadPanel.tsx`를 다음으로 교체:
```tsx
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Trash2, MessageSquare } from 'lucide-react';
import { MarkdownContent } from './MarkdownContent';
import { FileAttachment } from './FileAttachment';
import { ReactionBar } from './ReactionBar';
import { EmojiPickerButton } from './EmojiPicker';
import { ChatInput } from './ChatInput';
import { Avatar } from '@/components/ui/Avatar';
import { ClickableUser } from '@/components/ui/UserProfilePopup';
import { getRoleColorClass, getMessageDisplayName } from './_lib';
import type { MessageDto } from '@campfire/shared';
import { RightSidebarShell } from './RightSidebarShell';

interface ThreadPanelProps {
  parentMessage: MessageDto;
  currentUserId?: string;
  classId?: string | null;
  channelName?: string | null;
  channelType?: string;
  onClose: () => void;
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  onGroupMentionClick?: (slug: string, e: React.MouseEvent) => void;
  getUserStatus?: (userId: string) => string;
  onSendDM?: (userId: string) => void;
  onMention?: (userName: string) => void;
}

const noop = () => {};

function formatRelative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return '방금';
  if (min < 60) return `${min}분 전`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}시간 전`;
  return new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}

function ThreadMessageRow({
  msg, isGroupStart, currentUserId, onUserMentionClick, onGroupMentionClick, getUserStatus, onSendDM, onMention, onEdit, onDelete,
}: {
  msg: MessageDto;
  isGroupStart: boolean;
  currentUserId?: string;
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  onGroupMentionClick?: (slug: string, e: React.MouseEvent) => void;
  getUserStatus?: (userId: string) => string;
  onSendDM?: (userId: string) => void;
  onMention?: (userName: string) => void;
  onEdit?: (id: string, content: string) => void;
  onDelete?: (id: string) => void;
}) {
  const isOwn = msg.userId === currentUserId;
  const isEdited = msg.createdAt !== msg.updatedAt;
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState(msg.content);

  return (
    <div className="group/reply relative flex gap-3 px-1 py-1">
      <div className="w-9 flex-shrink-0">
        {isGroupStart ? (
          <ClickableUser userId={msg.userId} userName={getMessageDisplayName(msg.userName)} userAvatarUrl={msg.userAvatarUrl} userStatus={getUserStatus?.(msg.userId)} currentUserId={currentUserId ?? ''} onSendDM={onSendDM ?? noop} onMention={onMention ?? noop}>
            <Avatar userId={msg.userId} name={getMessageDisplayName(msg.userName)} avatarUrl={msg.userAvatarUrl} size="sm" />
          </ClickableUser>
        ) : null}
      </div>
      <div className="min-w-0 flex-1">
        {isGroupStart && (
          <div className="flex items-baseline gap-2">
            <ClickableUser userId={msg.userId} userName={getMessageDisplayName(msg.userName)} userAvatarUrl={msg.userAvatarUrl} userStatus={getUserStatus?.(msg.userId)} currentUserId={currentUserId ?? ''} onSendDM={onSendDM ?? noop} onMention={onMention ?? noop}>
              <span className={`text-sm font-bold hover:underline ${getRoleColorClass(msg.userRole)}`}>{getMessageDisplayName(msg.userName)}</span>
            </ClickableUser>
            <span className="text-[10px] text-zinc-600">{formatRelative(msg.createdAt)}</span>
            {isEdited && <span className="text-[10px] text-zinc-600">(수정됨)</span>}
          </div>
        )}

        {isEditing ? (
          <div className="mt-1">
            <input
              autoFocus
              type="text"
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { onEdit?.(msg.id, editContent.trim()); setIsEditing(false); }
                if (e.key === 'Escape') { setEditContent(msg.content); setIsEditing(false); }
              }}
              className="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-white focus:outline-none focus:ring-1 focus:ring-orange-500"
            />
            <div className="mt-1 text-[10px] text-zinc-600">Enter 저장 · Esc 취소</div>
          </div>
        ) : (
          <>
            <MarkdownContent content={msg.content} onUserMentionClick={onUserMentionClick} onGroupMentionClick={onGroupMentionClick} />
            {msg.attachments && msg.attachments.length > 0 && (
              <div className="space-y-1">{msg.attachments.map((att) => <FileAttachment key={att.id} attachment={att} />)}</div>
            )}
            <ReactionBar messageId={msg.id} initialReactions={msg.reactions} />
          </>
        )}
      </div>

      {/* 호버 툴바 */}
      {!isEditing && (
        <div className="absolute -top-3 right-1 hidden items-center gap-0.5 rounded-lg border border-zinc-700/80 bg-[#232428] p-1 shadow-xl group-hover/reply:flex">
          <EmojiPickerButton onSelect={(emoji) => {
            window.dispatchEvent(new CustomEvent('reaction-toggle-request', { detail: { messageId: msg.id, emoji } }));
          }} />
          {isOwn && (
            <>
              <button onClick={() => { setEditContent(msg.content); setIsEditing(true); }} className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-700 hover:text-white" title="수정"><Pencil size={14} /></button>
              <button onClick={() => onDelete?.(msg.id)} className="rounded-md p-1.5 text-zinc-400 hover:bg-red-900/50 hover:text-red-400" title="삭제"><Trash2 size={14} /></button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function ThreadPanel({
  parentMessage, currentUserId, classId, channelName, channelType,
  onClose, onUserMentionClick, onGroupMentionClick, getUserStatus, onSendDM, onMention,
}: ThreadPanelProps) {
  const [replies, setReplies] = useState<MessageDto[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const cancelledRef = useRef(false);
  const fetchingRef = useRef(false);

  const fetchReplies = useCallback(async () => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      setIsLoading(true);
      const res = await fetch(`/api/v1/messages/${parentMessage.id}/thread?limit=100`);
      if (cancelledRef.current) return;
      if (res.ok) {
        const json = await res.json() as { data: MessageDto[] };
        if (!cancelledRef.current) setReplies(json.data);
      }
    } catch { /* network */ } finally {
      fetchingRef.current = false;
      if (!cancelledRef.current) setIsLoading(false);
    }
  }, [parentMessage.id]);

  // 최초 1회 fetch + 소켓 기반 실시간 refetch (10초 폴링 제거 — chat:thread:replied → thread-replied 윈도우 이벤트)
  useEffect(() => {
    cancelledRef.current = false;
    fetchReplies();
    return () => { cancelledRef.current = true; };
  }, [fetchReplies]);

  useEffect(() => {
    function handleThreadReplied(e: Event) {
      const detail = (e as CustomEvent).detail as { parentMessageId: string };
      if (detail.parentMessageId === parentMessage.id) fetchReplies();
    }
    window.addEventListener('thread-replied', handleThreadReplied);
    return () => window.removeEventListener('thread-replied', handleThreadReplied);
  }, [parentMessage.id, fetchReplies]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [replies.length]);

  const postThreadReply = useCallback(async (content: string, attachments?: { fileName: string; fileSize: number; mimeType: string; url: string }[]) => {
    const res = await fetch(`/api/v1/messages/${parentMessage.id}/thread`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, attachments }),
    });
    if (res.ok) {
      const json = await res.json() as { data: MessageDto };
      setReplies((prev) => prev.some((r) => r.id === json.data.id) ? prev : [...prev, json.data]);
      window.dispatchEvent(new CustomEvent('thread-reply-added', { detail: { parentMessageId: parentMessage.id } }));
      window.dispatchEvent(new CustomEvent('thread-reply-request', { detail: { channelId: parentMessage.channelId, parentMessageId: parentMessage.id } }));
    }
  }, [parentMessage.id, parentMessage.channelId]);

  const handleEdit = useCallback(async (replyId: string, content: string) => {
    if (!content) return;
    const res = await fetch(`/api/v1/messages/${replyId}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content }),
    });
    if (res.ok) setReplies((prev) => prev.map((r) => r.id === replyId ? { ...r, content, updatedAt: new Date().toISOString() } : r));
  }, []);

  const handleDelete = useCallback(async (replyId: string) => {
    const res = await fetch(`/api/v1/messages/${replyId}`, { method: 'DELETE' });
    if (res.ok) setReplies((prev) => prev.filter((r) => r.id !== replyId));
  }, []);

  return (
    <RightSidebarShell
      icon={<MessageSquare size={14} />}
      title="스레드"
      count={replies.length}
      onClose={onClose}
      closeLabel="스레드 닫기"
      widthClassName="md:w-[420px]"
      footer={
        <div className="border-t border-[#202225] p-2">
          <ChatInput
            onSend={postThreadReply}
            disabled={false}
            classId={classId}
            channelId={parentMessage.channelId}
            channelName={channelName}
            channelType={channelType}
          />
        </div>
      }
    >
      {/* 부모 메시지 */}
      <div className="border-b border-[#202225] px-3 py-3">
        <ThreadMessageRow
          msg={parentMessage}
          isGroupStart
          currentUserId={currentUserId}
          onUserMentionClick={onUserMentionClick}
          onGroupMentionClick={onGroupMentionClick}
          getUserStatus={getUserStatus}
          onSendDM={onSendDM}
          onMention={onMention}
        />
      </div>

      {/* 답글 목록 */}
      <div className="px-3 py-2">
        {!isLoading && replies.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 text-zinc-500">
            <MessageSquare size={32} className="mb-3 opacity-40" />
            <p className="text-sm font-medium">아직 답글이 없습니다</p>
            <p className="mt-1 text-xs text-zinc-600">대화를 시작해 보세요</p>
          </div>
        )}
        {replies.map((reply, i) => {
          const prev = replies[i - 1];
          const isGroupStart = !prev || prev.userId !== reply.userId;
          return (
            <ThreadMessageRow
              key={reply.id}
              msg={reply}
              isGroupStart={isGroupStart}
              currentUserId={currentUserId}
              onUserMentionClick={onUserMentionClick}
              onGroupMentionClick={onGroupMentionClick}
              getUserStatus={getUserStatus}
              onSendDM={onSendDM}
              onMention={onMention}
              onEdit={handleEdit}
              onDelete={handleDelete}
            />
          );
        })}
        <div ref={bottomRef} />
      </div>
    </RightSidebarShell>
  );
}
```

- [ ] **Step 2: 타입/린트 확인**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 성공 (신규 lint 에러 없음)

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/chat/components/ThreadPanel.tsx
git commit -m "feat(chat): 스레드 패널 슬랙화 — ChatInput 컴포저·아바타·프로필 팝업·리액션·첨부, 폴링 제거"
```

---

## Task 6: ChatPanel — ThreadPanel에 신규 props 전달

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx` (ThreadPanel 렌더, line ~660-668)

ThreadPanel이 ChatInput·ClickableUser를 구동하도록 classId/channelName/channelType/getUserStatus/onSendDM/onMention 전달. 이 값들은 ChatPanel에 이미 존재(classId, channelName, channelType props; getUserStatus prop; handleSendDm; onMention 핸들러).

- [ ] **Step 1: 렌더 교체**

`<ThreadPanel ... />`(line ~661-667)를 다음으로 교체:
```tsx
        <ThreadPanel
          parentMessage={threadMessage}
          currentUserId={userId}
          classId={classId}
          channelName={channelName}
          channelType={channelType}
          onClose={() => setThreadMessage(null)}
          onUserMentionClick={handleUserMentionClick}
          onGroupMentionClick={handleGroupMentionClick}
          getUserStatus={getUserStatus}
          onSendDM={handleSendDm}
          onMention={handleMention}
        />
```
> 참고: `handleMention`·`handleSendDm`·`getUserStatus`는 ChatPanel에 이미 존재하며 MessageList에 동일하게 전달된다(line ~570-574). ThreadPanel도 동일 핸들러를 재사용한다.

- [ ] **Step 2: 타입 확인**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 성공. (chatInputRef·handleSendDm·getUserStatus 존재 확인 — 없으면 MessageList에 전달된 동일 prop을 사용)

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "feat(chat): ThreadPanel에 컴포저·프로필 팝업 구동 props 전달"
```

---

## Task 7: 부모 메시지 스레드 요약 (MessageList)

**Files:**
- Modify: `apps/web/src/features/chat/components/MessageList.tsx` (line ~366-370 답글 버튼)

"N개의 답글" 텍스트 버튼을 참여자 아바타 + 답글 수 + "마지막 답글 X 전" 슬랙형 요약으로 교체.

- [ ] **Step 1: 요약 렌더 교체**

`{(msg.replyCount ?? 0) > 0 && (...)}`(line 366-370)를 다음으로 교체:
```tsx
            {(msg.replyCount ?? 0) > 0 && (
              <button onClick={() => onOpenThread?.(msg)} className="mt-1 flex items-center gap-2 rounded-md border border-transparent px-1.5 py-1 hover:border-zinc-700 hover:bg-[#2b2d31]">
                <div className="flex -space-x-1.5">
                  {(msg.threadParticipants ?? []).map((p) => (
                    <Avatar key={p.id} userId={p.id} name={p.name} avatarUrl={p.avatarUrl} size="xs" />
                  ))}
                </div>
                <span className="text-xs font-medium text-orange-400 hover:underline">{formatReplyCountLabel(msg.replyCount ?? 0)}</span>
                {msg.threadLastReplyAt && (
                  <span className="text-[11px] text-zinc-500">마지막 답글 {formatThreadLastReply(msg.threadLastReplyAt)}</span>
                )}
              </button>
            )}
```

- [ ] **Step 2: formatThreadLastReply 헬퍼 추가**

`apps/web/src/features/chat/components/_lib.ts`의 `formatReplyCountLabel`(line ~362) 다음에 추가:
```ts
/** 스레드 마지막 답글 상대시각 — "방금 전" / "N분 전" / "N시간 전" / 날짜. */
export function formatThreadLastReply(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return '방금 전';
  if (min < 60) return `${min}분 전`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}시간 전`;
  return new Date(iso).toLocaleDateString('ko-KR');
}
```
그리고 `MessageList.tsx`의 `_lib` import에 `formatThreadLastReply` 추가(`formatReplyCountLabel` 옆).

- [ ] **Step 3: 타입/린트 확인**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 성공

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/chat/components/MessageList.tsx apps/web/src/features/chat/components/_lib.ts
git commit -m "feat(chat): 부모 메시지 스레드 요약 — 참여자 아바타·마지막 답글 시각"
```

---

## Task 8: ThreadPanel 렌더 테스트

**Files:**
- Create: `apps/web/src/features/chat/components/ThreadPanel.test.tsx`

- [ ] **Step 1: 테스트 작성**

```tsx
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import { ThreadPanel } from './ThreadPanel';
import type { MessageDto } from '@campfire/shared';

vi.mock('./ChatInput', () => ({ ChatInput: () => <div data-testid="chat-input">composer</div> }));
vi.mock('./MarkdownContent', () => ({ MarkdownContent: ({ content }: { content: string }) => <div>{content}</div> }));
vi.mock('./FileAttachment', () => ({ FileAttachment: ({ attachment }: { attachment: { fileName: string } }) => <div>att:{attachment.fileName}</div> }));
vi.mock('./ReactionBar', () => ({ ReactionBar: () => <div data-testid="reaction-bar" /> }));
vi.mock('./EmojiPicker', () => ({ EmojiPickerButton: () => <button>emoji</button> }));
vi.mock('@/components/ui/Avatar', () => ({ Avatar: ({ name }: { name: string }) => <div>avatar:{name}</div> }));
vi.mock('@/components/ui/UserProfilePopup', () => ({ ClickableUser: ({ children }: { children: React.ReactNode }) => <span>{children}</span> }));
vi.mock('./RightSidebarShell', () => ({ RightSidebarShell: ({ children, footer }: { children: React.ReactNode; footer: React.ReactNode }) => <div>{children}{footer}</div> }));

const parent: MessageDto = {
  id: 'parent-1', channelId: 'ch-1', userId: 'u-1', userName: '부모', content: '부모 메시지',
  createdAt: '2026-05-23T00:00:00Z', updatedAt: '2026-05-23T00:00:00Z',
};

describe('ThreadPanel', () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{
        id: 'reply-1', channelId: 'ch-1', threadId: 'parent-1', userId: 'r-1', userName: '강사', userRole: 'INSTRUCTOR',
        content: '답글내용', createdAt: '2026-05-23T01:00:00Z', updatedAt: '2026-05-23T01:00:00Z',
        attachments: [{ id: 'a-1', fileName: 'pic.png', fileSize: 1, mimeType: 'image/png', url: 'http://x/pic.png' }],
        reactions: [],
      }] }),
    }) as unknown as typeof fetch;
  });
  afterEach(() => { vi.restoreAllMocks(); cleanup(); });

  it('ChatInput 컴포저를 렌더한다', async () => {
    render(<ThreadPanel parentMessage={parent} currentUserId="u-9" onClose={() => {}} />);
    expect(screen.getByTestId('chat-input')).toBeTruthy();
  });

  it('답글의 첨부·리액션바를 렌더한다', async () => {
    render(<ThreadPanel parentMessage={parent} currentUserId="u-9" onClose={() => {}} />);
    await waitFor(() => screen.getByText('답글내용'));
    expect(screen.getByText('att:pic.png')).toBeTruthy();
    expect(screen.getAllByTestId('reaction-bar').length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: 통과 확인**

Run: `pnpm --filter @campfire/web test ThreadPanel`
Expected: PASS (2 tests)

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/chat/components/ThreadPanel.test.tsx
git commit -m "test(chat): 스레드 패널 컴포저·첨부·리액션 렌더 테스트"
```

---

## Task 9: 전체 검증 + 런타임 확인

**Files:** (없음 — 검증만)

- [ ] **Step 1: 전체 verify**

Run: `pnpm verify`
Expected: lint + typecheck + test 통과 (사전 환경 의존 통합 테스트 `src/__tests__/api/admin.test.ts`는 서버 필요 — 무관 실패로 간주).

- [ ] **Step 2: dev 런타임 확인 (chrome-devtools)**

1. 메시지에 스레드 답글 작성 → 컴포저에서 **멘션 자동완성·이모지·이미지/파일 첨부** 동작.
2. 답글에 **아바타·이름(역할색)** 표시, 이름 클릭 → **프로필 팝업**.
3. 답글에 **리액션 추가/표시**, **첨부 렌더**.
4. 두 번째 계정에서 답글 작성 → 첫 계정 패널에 **실시간 반영**(폴링 없이).
5. 메인 타임라인 부모 메시지에 **참여자 아바타 + 답글 수 + "마지막 답글 X 전"**, 클릭 진입.

- [ ] **Step 3: 결과 보고** — UI 확인 불가 항목은 명시.

---

## Self-Review (작성자 체크 완료)

**Spec coverage:**
- 리치 답글 컴포저(멘션·이모지·첨부·마크다운) → Task 5(ChatInput 재사용) + Task 3(POST 첨부) ✅
- 실시간(폴링 제거) → Task 5(기존 thread-replied refetch, 폴링 제거) ✅
- 답글 아바타·프로필 팝업·역할색·그룹핑 → Task 2(userRole) + Task 5(Avatar/ClickableUser/그룹핑) ✅
- 답글 리액션 → Task 2(GET reactions) + Task 5(ReactionBar) ✅
- 답글 첨부 표시 → Task 2(GET attachments) + Task 5(FileAttachment) ✅
- 부모 스레드 요약(참여자·마지막 답글) → Task 1(DTO) + Task 4(집계) + Task 7(렌더) ✅
- 마이그레이션 없음 → DB 변경 태스크 없음 ✅

**Type consistency:** `threadParticipants: {id,name,avatarUrl}[]`·`threadLastReplyAt: string|null` Task 1 정의 → Task 4 생성 → Task 7 소비 일치. 답글 DTO의 `userRole`·`attachments`·`reactions` Task 2 생성 → Task 5 소비(`MessageDto` 기존 필드) 일치. ThreadPanel props(classId/channelName/channelType/getUserStatus/onSendDM/onMention) Task 5 정의 → Task 6 전달 일치.

**Placeholder scan:** 없음 — 모든 코드 블록 실제 코드. (Task 6의 onMention/chatInputRef·getUserStatus·handleSendDm 존재는 구현 시 ChatPanel에서 확인하도록 명시.)
