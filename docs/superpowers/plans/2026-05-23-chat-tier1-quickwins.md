# 채팅 Tier 1 Quick Wins Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 전수조사 Tier 1의 8개 채팅 사용성/정합성 quick win을 구현한다(마이그레이션 없음, 소켓 코어 미접촉).

**Architecture:** 대부분 프론트엔드 변경 + 읽음 API 1건 확장. 기존 컴포넌트/훅에 최소 침습으로 기능 추가. 본인 DND 상태는 모듈 스코프 store(`self-status.ts`)로 공유해 prop drilling 회피.

**Tech Stack:** TypeScript strict, Next.js App Router, React + Tailwind, tiptap, Prisma, vitest.

**Spec:** `docs/superpowers/specs/2026-05-23-chat-tier1-quickwins-design.md`

---

## Task 1 (Q4): DND 알림 억제

**Files:**
- Create: `apps/web/src/lib/self-status.ts`
- Modify: `apps/web/src/components/layout/AppShell.tsx` (status 동기화 지점 + showBrowserNotification 호출부 ~199)
- Modify: `apps/web/src/features/chat/hooks/useMessages.ts` (playNotificationSound 호출부 ~221)

- [ ] **Step 1: self-status 모듈 생성**

`apps/web/src/lib/self-status.ts`:
```ts
// 본인 현재 presence 상태의 모듈 스코프 캐시. AppShell이 set, 알림 가드가 read (prop drilling 회피).
let selfStatus = 'online';
export function setSelfStatus(s: string): void { selfStatus = s; }
export function isSelfDnd(): boolean { return selfStatus === 'dnd'; }
```

- [ ] **Step 2: AppShell에서 상태 set + 브라우저 알림 가드**

`AppShell.tsx`에서 `currentUserStatus`를 set하는 모든 지점(초기 `/api/v1/users/me` 로드, `'user-status-change'` 핸들러) 직후 `setSelfStatus(<새 상태>)` 호출. import 추가:
```ts
import { setSelfStatus, isSelfDnd } from '@/lib/self-status';
```
그리고 `showBrowserNotification(...)` 호출(라인 ~199-204)을 `if (!isSelfDnd()) { showBrowserNotification(...) }`로 감싼다.

- [ ] **Step 3: useMessages 알림음 가드**

`useMessages.ts` 라인 ~220의 조건에 `&& !isSelfDnd()` 추가:
```ts
      if (document.hidden && isSoundEnabled() && !isChannelMuted(payload.channelId) && !isSelfDnd()) {
        playNotificationSound();
      }
```
import 추가: `import { isSelfDnd } from '@/lib/self-status';`

- [ ] **Step 4: 검증**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 성공. 런타임은 Task 9에서 확인.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/lib/self-status.ts apps/web/src/components/layout/AppShell.tsx apps/web/src/features/chat/hooks/useMessages.ts
git commit -m "feat(chat): DND 상태에서 알림음·브라우저 알림 억제"
```

---

## Task 2 (Q1): 재연결 시 수신 메시지 리싱크

**Files:**
- Modify: `apps/web/src/features/chat/hooks/useMessages.ts`

소켓 `connect` 시 현재 열린 채널의 최근 메시지를 refetch해 병합. optimistic(temp)/failed 메시지는 보존, 서버 메시지는 id로 dedup.

- [ ] **Step 1: refetch+merge 함수 추가**

`useMessages.ts`에서 채널 변경 effect의 `load()`와 별개로, 컴포넌트 스코프에 `resyncMessages` 콜백 추가(socketRef·lastLoadedChannelRef·setMessages 접근 가능 위치):
```ts
  const resyncMessages = useCallback(async () => {
    const chId = lastLoadedChannelRef.current;
    if (!chId) return;
    try {
      const res = await fetch(`/api/v1/channels/${chId}/messages?limit=50`);
      if (!res.ok) return;
      const json = await res.json() as { data: MessageDto[] };
      if (lastLoadedChannelRef.current !== chId) return; // await 중 채널 전환 가드
      setMessages((prev) => {
        // optimistic(temp)·failed 메시지는 보존, 서버 메시지는 id로 머지(중복 제거)
        const pending = prev.filter((m) => isOptimisticMessageId(m.id) || isFailedMessageId(m.id));
        const serverIds = new Set(json.data.map((m) => m.id));
        const keptPending = pending.filter((m) => !serverIds.has(m.id));
        return [...json.data, ...keptPending];
      });
    } catch { /* non-critical */ }
  }, []);
```
(`isOptimisticMessageId`/`isFailedMessageId`는 이미 import됨. `MessageDto`도 import됨.)

- [ ] **Step 2: connect 핸들러에 resync 연결**

소켓 룸 join/leave effect(라인 ~170-187)에서 `joinRoom`와 함께 resync도 호출하도록, `socket.on('connect', ...)`에서 `joinRoom()` 후 `void resyncMessages()` 추가. 기존 `joinRoom` 핸들러를 수정:
```ts
    function joinRoom() {
      // ... 기존 join 로직 ...
      void resyncMessages();
    }
```
(effect deps에 `resyncMessages` 추가. resync는 useCallback([])이라 안정적.)

- [ ] **Step 3: 검증**

Run: `pnpm --filter @campfire/web typecheck`
Expected: 성공.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/chat/hooks/useMessages.ts
git commit -m "feat(chat): 소켓 재연결 시 열린 채널 메시지 리싱크 (수신 누락 방지)"
```

---

## Task 3 (Q5): 읽지 않음으로 표시

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/read/route.ts`
- Test: `apps/web/src/app/api/v1/channels/[channelId]/read/__tests__/route.test.ts` (없으면 생성)
- Modify: `apps/web/src/features/chat/hooks/useUnreadCounts.ts`
- Modify: `apps/web/src/features/chat/components/MessageList.tsx` (호버 메뉴)
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx` + `apps/web/src/components/layout/AppShell.tsx` (배선)

- [ ] **Step 1: read API 확장 테스트 작성**

`read/__tests__/route.test.ts` (기존 패턴: auth+prisma mock):
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: { message: { findUnique: vi.fn() }, channelReadState: { upsert: vi.fn() } },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { POST } from '../route';
function ctx() { return { params: Promise.resolve({ channelId: 'ch-1' }) }; }

describe('POST read', () => {
  beforeEach(() => { vi.resetAllMocks(); mockAuth.mockResolvedValue({ user: { id: 'u-1' } }); mockPrisma.channelReadState.upsert.mockResolvedValue({}); });
  it('unread:true면 lastReadAt을 대상 메시지 직전으로 설정', async () => {
    mockPrisma.message.findUnique.mockResolvedValue({ createdAt: new Date('2026-05-23T00:00:00.500Z') });
    const req = new Request('http://localhost/api/v1/channels/ch-1/read', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ messageId: 'm-5', unread: true }) });
    const res = await POST(req, ctx());
    expect(res.status).toBe(200);
    const arg = mockPrisma.channelReadState.upsert.mock.calls[0][0];
    const setAt = arg.update.lastReadAt as Date;
    expect(setAt.getTime()).toBe(new Date('2026-05-23T00:00:00.500Z').getTime() - 1);
  });
});
```

- [ ] **Step 2: 실패 확인**

Run: `pnpm --filter @campfire/web test "read/__tests__/route"`
Expected: FAIL (unread 미지원).

- [ ] **Step 3: read route 확장**

`read/route.ts` POST: body 파싱을 `{ messageId: string; unread?: boolean }`로 확장. `unread === true`면 대상 메시지 createdAt 조회 후 `lastReadAt = new Date(createdAt.getTime() - 1)`, `lastReadMessageId = null`로 upsert. 아니면 기존 동작(lastReadMessageId=messageId, lastReadAt=now) 유지. 예:
```ts
  const body = (await req.json()) as { messageId: string; unread?: boolean };
  if (!body.messageId) return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'messageId required' } }, { status: 400 });

  let lastReadAt = new Date();
  let lastReadMessageId: string | null = body.messageId;
  if (body.unread) {
    const target = await prisma.message.findUnique({ where: { id: body.messageId }, select: { createdAt: true } });
    if (!target) return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Message not found' } }, { status: 404 });
    lastReadAt = new Date(target.createdAt.getTime() - 1);
    lastReadMessageId = null;
  }
  await prisma.channelReadState.upsert({
    where: { userId_channelId: { userId: session.user.id, channelId } },
    update: { lastReadMessageId, lastReadAt },
    create: { userId: session.user.id, channelId, lastReadMessageId, lastReadAt },
  });
```
(기존 upsert 키/필드명을 현재 코드와 일치시킬 것 — 현재 `lastReadMessageId`/`lastReadAt` 사용.)

- [ ] **Step 4: 통과 확인**

Run: `pnpm --filter @campfire/web test "read/__tests__/route"` → PASS. typecheck 성공.

- [ ] **Step 5: useUnreadCounts에 markAsUnread 추가**

`useUnreadCounts.ts`에 추가(반환 객체에도 포함):
```ts
  const markAsUnread = useCallback(async (channelId: string, messageId: string) => {
    await fetch(`/api/v1/channels/${channelId}/read`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId, unread: true }),
    }).catch(() => {});
    lastReadRef.current.delete(channelId); // markAsRead dedup 해제
    fetchUnread(); // 카운트 재동기화
  }, [fetchUnread]);
```
`return { unreadCounts, markAsRead, markAsUnread, loaded };`

- [ ] **Step 6: MessageList 호버 메뉴 항목 + ChatPanel/AppShell 배선**

`MessageList.tsx` MessageListProps + MessageItem props에 `onMarkUnread?: (messageId: string) => void` 추가. 데스크톱 호버 메뉴(라인 ~206-215 Link2 버튼 다음)에 추가:
```tsx
            {onMarkUnread && (
              <button onClick={() => onMarkUnread(msg.id)} className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white" title="읽지 않음으로 표시">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3"/><path d="M3 12h6m6 0h6"/></svg>
              </button>
            )}
```
MessageItem 호출부에 `onMarkUnread={onMarkUnread}` 전달, MessageList 시그니처에 `onMarkUnread` 추가.
`ChatPanel.tsx`: `onMarkUnread?: (channelId: string, messageId: string) => void` prop 추가 → MessageList에 `onMarkUnread={(msgId) => channelId && onMarkUnread?.(channelId, msgId)}` 전달.
`AppShell.tsx`: `markAsUnread`를 useUnreadCounts에서 구조분해 → ChatPanel에 `onMarkUnread={markAsUnread}` 전달.

- [ ] **Step 7: 검증 + 커밋**

Run: `pnpm --filter @campfire/web typecheck`
```bash
git add "apps/web/src/app/api/v1/channels/[channelId]/read/route.ts" "apps/web/src/app/api/v1/channels/[channelId]/read/__tests__/route.test.ts" apps/web/src/features/chat/hooks/useUnreadCounts.ts apps/web/src/features/chat/components/MessageList.tsx apps/web/src/features/chat/components/ChatPanel.tsx apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(chat): 메시지 읽지 않음으로 표시 (read API unread 옵션 + 호버 메뉴)"
```

---

## Task 4 (Q6): 첫 안 읽은 메시지로 이동 배너

**Files:**
- Modify: `apps/web/src/features/chat/components/MessageList.tsx`

`newLineAfterMsgId`가 설정돼 있으면(읽지 않음 존재) 메시지 영역 상단에 배너 버튼 → 첫 안읽음 메시지로 스크롤. 첫 안읽음 = `sorted`에서 `sorted[i-1].id === newLineAfterMsgId`인 메시지.

- [ ] **Step 1: 첫 안읽음 id 계산 + 배너 렌더**

`MessageList` 함수 본문에서 첫 안읽음 id 계산:
```ts
  const firstUnreadId = (() => {
    if (!newLineAfterMsgId) return null;
    const idx = sorted.findIndex((m, i) => sorted[i - 1]?.id === newLineAfterMsgId);
    return idx >= 0 ? sorted[idx].id : null;
  })();
```
스크롤 컨테이너 상단(메시지 목록을 감싸는 스크롤 div의 첫 자식, 또는 헤더 바로 아래)에 배너:
```tsx
      {firstUnreadId && (
        <button
          onClick={() => document.getElementById(`msg-${firstUnreadId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
          className="sticky top-0 z-20 mx-auto flex items-center gap-1 rounded-b-md bg-orange-500/90 px-3 py-1 text-[11px] font-medium text-white shadow hover:bg-orange-500"
        >
          읽지 않은 메시지로 이동 ↑
        </button>
      )}
```
(배치 위치는 스크롤 컨테이너 내부 최상단. 기존 레이아웃에 맞게 sticky 컨테이너에 삽입.)

- [ ] **Step 2: 검증 + 커밋**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
```bash
git add apps/web/src/features/chat/components/MessageList.tsx
git commit -m "feat(chat): 첫 안 읽은 메시지로 이동 배너"
```

---

## Task 5 (Q7): 컴포저 서식 툴바

**Files:**
- Modify: `apps/web/package.json` (의존성 `@tiptap/extension-link`)
- Modify: `apps/web/src/features/chat/components/ChatInput.tsx`

StarterKit은 bold/italic/strike/code/bulletList/orderedList 포함. 링크는 `@tiptap/extension-link` 추가 필요.

- [ ] **Step 1: 링크 확장 설치**

Run: `pnpm --filter @campfire/web add @tiptap/extension-link`
Expected: package.json에 추가, 설치 성공.

- [ ] **Step 2: 에디터에 Link 확장 추가**

`ChatInput.tsx` import: `import Link from '@tiptap/extension-link';`. `useEditor` extensions 배열에 추가:
```ts
      Link.configure({ openOnClick: false, autolink: true }),
```

- [ ] **Step 3: 툴바 버튼 행 추가**

액션바 `<div className="flex items-center gap-1.5 px-3 py-1.5">`(라인 ~531) 바로 위에 툴바 행 삽입:
```tsx
        {editor && (
          <div className="flex items-center gap-0.5 border-b border-zinc-700/40 px-3 py-1">
            {([
              ['bold', '굵게', () => editor.chain().focus().toggleBold().run(), 'B'],
              ['italic', '기울임', () => editor.chain().focus().toggleItalic().run(), 'I'],
              ['strike', '취소선', () => editor.chain().focus().toggleStrike().run(), 'S'],
              ['code', '코드', () => editor.chain().focus().toggleCode().run(), '<>'],
              ['bulletList', '글머리표', () => editor.chain().focus().toggleBulletList().run(), '•'],
              ['orderedList', '번호', () => editor.chain().focus().toggleOrderedList().run(), '1.'],
            ] as const).map(([mark, title, cmd, label]) => (
              <button key={mark} type="button" onMouseDown={(e) => { e.preventDefault(); cmd(); }} title={title}
                className={`rounded px-1.5 py-0.5 text-xs ${editor.isActive(mark) ? 'bg-zinc-600 text-white' : 'text-zinc-400 hover:bg-zinc-700 hover:text-white'}`}>
                {label}
              </button>
            ))}
            <button type="button" onMouseDown={(e) => { e.preventDefault(); const url = window.prompt('링크 URL'); if (url) editor.chain().focus().setLink({ href: url }).run(); }} title="링크"
              className={`rounded px-1.5 py-0.5 text-xs ${editor.isActive('link') ? 'bg-zinc-600 text-white' : 'text-zinc-400 hover:bg-zinc-700 hover:text-white'}`}>🔗</button>
          </div>
        )}
```
(`onMouseDown` + `preventDefault`로 에디터 포커스 유지.)

- [ ] **Step 4: 검증 + 커밋**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
```bash
git add apps/web/package.json pnpm-lock.yaml apps/web/src/features/chat/components/ChatInput.tsx
git commit -m "feat(chat): 컴포저 서식 툴바 (굵게·기울임·취소선·코드·리스트·링크)"
```

---

## Task 6 (Q8): 검색 개선 (결과 수·키보드 네비·작성자 필터)

**Files:**
- Modify: `apps/web/src/features/chat/components/SearchModal.tsx`
- Modify: `apps/web/src/features/chat/components/_lib.ts` (buildSearchQueryParams에 userId)

검색 API는 이미 `userId` 지원. UI만 추가.

- [ ] **Step 1: buildSearchQueryParams에 userId 추가**

`_lib.ts`의 `buildSearchQueryParams(q, f)`에서 필터에 `userId`가 있으면 params에 추가하도록 확장(필터 타입에 `userId?: string` 추가). 단위 테스트가 있으면(`_lib.test.ts`) userId 케이스 추가.

- [ ] **Step 2: SearchModal — 결과 수 + 작성자 필터 + 키보드 네비**

`SearchModal.tsx`:
- 결과 헤더에 `{results.length}개 결과` 표시.
- 고급 필터 패널에 작성자 입력(텍스트 → `/api/v1/users/search?q=&classId=`로 autocomplete, 선택 시 `filters.userId` 설정). classId는 현재 선택 클래스에서 얻음(props/context 확인).
- 결과 리스트에 `activeIndex` state. 검색 입력 `onKeyDown`: ArrowDown/ArrowUp로 `activeIndex` 이동, Enter로 `results[activeIndex]` 점프(`onNavigate` + onClose), Escape 닫기(기존). 활성 항목 하이라이트.

- [ ] **Step 3: 검증 + 커밋**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web test SearchModal _lib`
```bash
git add apps/web/src/features/chat/components/SearchModal.tsx apps/web/src/features/chat/components/_lib.ts
git commit -m "feat(chat): 검색 결과 수·키보드 네비·작성자 필터"
```

---

## Task 7 (Q2): 사이드바 음소거 표시

**Files:**
- Modify: `apps/web/src/lib/notification-settings.ts` (mute 변경 시 이벤트 발행)
- Modify: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx` (SortableChannelItem)

- [ ] **Step 1: mute 토글 시 커스텀 이벤트 발행**

`notification-settings.ts`의 `toggleMuteChannel`(라인 ~18) 끝에서 변경 후:
```ts
  window.dispatchEvent(new Event('campfire:mute-changed'));
```

- [ ] **Step 2: SortableChannelItem에 음소거 반영**

`ChatSidebar.tsx` SortableChannelItem(라인 ~828-899):
- `import { isChannelMuted } from '@/lib/notification-settings'; import { BellOff } from 'lucide-react';`
- 컴포넌트 안에서 mute 상태 구독:
```tsx
  const [muted, setMuted] = useState(() => isChannelMuted(ch.id));
  useEffect(() => {
    const update = () => setMuted(isChannelMuted(ch.id));
    window.addEventListener('campfire:mute-changed', update);
    return () => window.removeEventListener('campfire:mute-changed', update);
  }, [ch.id]);
```
- 채널명 옆에 음소거면 `<BellOff size={12} className="text-zinc-600" />` 표시, 채널명 클래스에 `muted ? 'text-zinc-600' : ...` 적용.
- unread 뱃지(라인 878-881): `muted`면 빨간 배경 대신 회색(`bg-zinc-600`)으로 렌더(카운트 유지):
```tsx
{hasUnread && (
  <span className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full ${muted ? 'bg-zinc-600' : 'bg-[#f04747]'} px-1.5 text-[10px] font-bold leading-none text-white ${canManage ? 'group-hover/ch:invisible' : ''}`}>
    {unread > 99 ? '99+' : unread}
  </span>
)}
```

- [ ] **Step 3: 검증 + 커밋**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
```bash
git add apps/web/src/lib/notification-settings.ts apps/web/src/components/layout/sidebars/ChatSidebar.tsx
git commit -m "feat(chat): 사이드바 음소거 채널 표시 (벨오프 아이콘·뱃지 흐림)"
```

---

## Task 8 (Q3): 새 DM 작성 버튼

**Files:**
- Create: `apps/web/src/features/chat/components/NewDmPicker.tsx`
- Modify: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx` (DM 헤더 + 버튼)

- [ ] **Step 1: NewDmPicker 컴포넌트 생성**

`apps/web/src/features/chat/components/NewDmPicker.tsx` — 유저 검색 → 선택 → POST /dm → onCreated(channelId, userName). 본인 id는 `useSession`으로 내부 취득(ChatSidebar엔 currentUserId prop 없음):
```tsx
'use client';
import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';

interface NewDmPickerProps { classId: string; onCreated: (channelId: string, userName: string) => void; onClose: () => void; }
interface UserHit { id: string; name: string; avatarUrl?: string | null; }

export function NewDmPicker({ classId, onCreated, onClose }: NewDmPickerProps) {
  const { data: session } = useSession();
  const currentUserId = session?.user?.id;
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<UserHit[]>([]);
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      const res = await fetch(`/api/v1/users/search?q=${encodeURIComponent(q)}&classId=${classId}`);
      if (!res.ok || cancelled) return;
      const json = await res.json() as { data: UserHit[] };
      if (!cancelled) setHits(json.data.filter((u) => u.id !== currentUserId));
    }, 200);
    return () => { cancelled = true; clearTimeout(t); };
  }, [q, classId, currentUserId]);

  async function startDm(userId: string, userName: string) {
    const res = await fetch('/api/v1/dm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targetUserId: userId }) });
    if (res.ok) { const json = await res.json() as { data: { channelId: string } }; onCreated(json.data.channelId, userName); onClose(); }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 pt-24" onClick={onClose}>
      <div className="w-80 rounded-lg border border-zinc-700 bg-[#2b2d31] p-3 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름으로 검색…"
          className="mb-2 w-full rounded bg-zinc-800 px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none" />
        <div className="max-h-72 overflow-y-auto">
          {hits.map((u) => (
            <button key={u.id} onClick={() => startDm(u.id, u.name)} className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm text-zinc-200 hover:bg-zinc-700">
              {u.name}
            </button>
          ))}
          {hits.length === 0 && <p className="px-2 py-3 text-center text-xs text-zinc-500">검색 결과 없음</p>}
        </div>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: ChatSidebar DM 헤더에 + 버튼**

`ChatSidebar.tsx`: `import { Plus } from 'lucide-react'; import { NewDmPicker } from '@/features/chat/components/NewDmPicker';` + `const [dmPickerOpen, setDmPickerOpen] = useState(false);`
DM 섹션 헤더(라인 ~346-355)를 `dmList.length > 0` 조건과 무관하게 항상 렌더하도록 조정하고, 헤더 우측에 `+` 버튼 추가:
```tsx
      <button onClick={() => setDmPickerOpen(true)} className="ml-auto rounded p-0.5 text-zinc-500 hover:text-zinc-200" title="새 메시지" aria-label="새 다이렉트 메시지">
        <Plus size={12} />
      </button>
```
그리고 picker 렌더 — classId는 `selectedClassId`, DM 이동은 기존 `onDmSelect(channelId, userName)` prop 재사용:
```tsx
      {dmPickerOpen && selectedClassId && (
        <NewDmPicker classId={selectedClassId} onClose={() => setDmPickerOpen(false)}
          onCreated={(chId, userName) => { onDmSelect?.(chId, userName); }} />
      )}
```
(`onDmSelect`는 ChatSidebar props에 이미 존재. `+` 버튼도 `selectedClassId`가 있을 때만 노출.)

- [ ] **Step 3: 검증 + 커밋**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
```bash
git add apps/web/src/features/chat/components/NewDmPicker.tsx apps/web/src/components/layout/sidebars/ChatSidebar.tsx
git commit -m "feat(chat): DM 섹션 새 메시지 작성 버튼 + 유저 검색 피커"
```

---

## Task 9: 전체 검증 + 런타임 QA

**Files:** (없음)

- [ ] **Step 1: 전체 verify**

Run: `pnpm verify`
Expected: lint+typecheck+test 통과(사전 환경 의존 `src/__tests__/api/admin.test.ts`는 서버 필요 — 무관 실패로 간주).

- [ ] **Step 2: dev 런타임 확인 (chrome-devtools)**

1. **Q7 툴바**: 컴포저 서식 버튼 표시·동작(굵게 등 토글).
2. **Q8 검색**: 결과 수·↑↓·Enter 점프·작성자 필터.
3. **Q2 음소거**: 채널 음소거 → 사이드바 🔕 + 뱃지 회색.
4. **Q3 새 DM**: DM `+` → 검색 → 선택 → DM 생성·이동.
5. **Q5 읽지않음**: 메시지 호버 → "읽지 않음으로 표시" → 채널 떠났다 오면 unread.
6. **Q6 점프**: 스크롤 올린 뒤 새 메시지 → 상단 배너 → 클릭 시 첫 안읽음으로.
7. **Q1 재연결**: (가능하면) 소켓 끊김 후 재연결 시 누락 메시지 채워짐.
8. **Q4 DND**: 상태 DND → 알림음·브라우저 알림 안 옴.

- [ ] **Step 3: 결과 보고** — UI 확인 불가 항목 명시.

---

## Self-Review (작성자 체크 완료)

**Spec coverage:** Q1→T2, Q2→T7, Q3→T8, Q4→T1, Q5→T3, Q6→T4, Q7→T5, Q8→T6. 8개 전부 매핑 ✅. DND=소리+브라우저알림(T1), 툴바=기본세트(T5) 결정 반영 ✅. 마이그레이션 없음 ✅.

**Type consistency:** `isSelfDnd()` T1 정의→T1 사용. `markAsUnread(channelId, messageId)`/`onMarkUnread` T3 일관. read API `{ messageId, unread? }` T3 정의→테스트/훅 일치. `buildSearchQueryParams` userId T6. NewDmPicker props(classId,currentUserId,onCreated,onClose) T8 일관.

**Placeholder scan:** 구현 중 확인 필요로 명시한 부분(ChatSidebar의 classId/currentUserId·DM 이동 핸들러, ChannelReadState 필드명, SearchModal classId 출처)은 "현재 코드와 일치시킬 것"으로 표기 — 실제 코드 확인 지점이며 placeholder 아님.
