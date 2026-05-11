# 채팅 UX fixes 6건 Implementation Plan (4 PR)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 채팅 영역 6개 결함 fix를 4개 PR로 분리. 다른 세션과 병렬 작업 안전.

**Architecture:** 각 PR은 별 branch + 별 task 묶음. PR 간 파일 영향 분산 → 동시 작업 시 충돌 회피. PR B·D만 ChatPanel/MarkdownContent에서 영역 분리 주의.

**Tech Stack:** Next.js 14, React, TipTap, ReactMarkdown, Tailwind, Prisma 6, Socket.io.

**Spec:** `docs/superpowers/specs/2026-05-11-chat-ux-fixes-design.md`

**병렬 안전 매트릭스**:
| PR | 주요 파일 | 충돌 우려 |
| --- | --- | --- |
| A (@all) | ChatInput, socket chat-handler, 새 fanout, MarkdownContent (@all regex) | MarkdownContent는 PR D와 영역 분리 |
| B (헤더) | ChatPanel.tsx 우측 상단 + 채널명 영역 | 단독 |
| C (DM) | Sidebar.tsx DM 섹션 | 단독 |
| D (줄바꿈) | MarkdownContent.tsx empty p override | PR A와 영역 분리 |

---

## PR A — `@all` 멘션

**Branch:** `feat/all-mention`

### Task A-1: TipTap @all suggestion entry

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatInput.tsx` (mention suggestion items 함수)

- [ ] **A-1.1: 현재 mention items 함수 read**

```bash
grep -n "items: ({ query" apps/web/src/features/chat/components/ChatInput.tsx
```

기대: TipTap Mention `items` callback이 사용자 검색 결과 반환. 

- [ ] **A-1.2: items 함수에 @all entry 추가**

```ts
items: ({ query }: { query: string }) => {
  // @all 특수 entry — 검색어 빈값이거나 'all'에 prefix-match면 상단 노출
  const showAll = query === '' || 'all'.startsWith(query.toLowerCase());
  const all: MentionItem = { id: '@all', label: 'all', isAll: true };
  return showAll ? [all, ...query] : query;
},
```

(기존 query 처리 패턴은 read 후 정확히 따름)

- [ ] **A-1.3: MentionPopup이 @all entry를 시각적으로 강조**

Popup 컴포넌트(MentionPopup 또는 동등)에서 `item.isAll` 시 별도 스타일 (전체 멘션 표시):

```tsx
{item.isAll && <span className="ml-2 text-[10px] text-orange-400">전체</span>}
```

- [ ] **A-1.4: typecheck**

```bash
pnpm typecheck
```

- [ ] **A-1.5: Commit**

```bash
git add apps/web/src/features/chat/components/ChatInput.tsx
git commit -m "feat(web): @all mention suggestion entry"
```

### Task A-2: 서버 fanout 로직

**Files:**
- Create: `apps/api/src/socket/fanout-all-mention.ts`
- Modify: `apps/api/src/socket/chat-handler.ts`

- [ ] **A-2.1: fanout-all-mention.ts 작성**

```ts
/**
 * @all mention 알림 fanout.
 * 채널의 모든 가시 권한자 (public이면 enrolled, private이면 ChannelMember + 관리역할/ADMIN)에게
 * 본인 제외하고 notification 생성.
 */
import { MANAGEMENT_ROLES } from '@campfire/shared';
import { prisma } from '../lib/prisma.js';

interface FanoutAllInput {
  messageId: string;
  channelId: string;
  classId: string;
  isPrivateChannel: boolean;
  senderId: string;
}

export async function fanoutAllMentionNotifications(input: FanoutAllInput): Promise<number> {
  const { messageId, channelId, classId, isPrivateChannel, senderId } = input;

  // 1. 가시 사용자 set
  let visibleIds: Set<string>;
  if (isPrivateChannel) {
    const [members, privileged] = await Promise.all([
      prisma.channelMember.findMany({
        where: { channelId },
        select: { userId: true },
      }),
      prisma.user.findMany({
        where: {
          OR: [
            { globalRole: 'ADMIN' },
            {
              enrollments: {
                some: { classId, role: { in: [...MANAGEMENT_ROLES] } },
              },
            },
          ],
        },
        select: { id: true },
      }),
    ]);
    visibleIds = new Set([
      ...members.map((m) => m.userId),
      ...privileged.map((p) => p.id),
    ]);
  } else {
    const enrolled = await prisma.enrollment.findMany({
      where: { classId },
      select: { userId: true },
    });
    visibleIds = new Set(enrolled.map((e) => e.userId));
  }

  // 2. 본인 제외
  visibleIds.delete(senderId);
  if (visibleIds.size === 0) return 0;

  // 3. createMany
  const result = await prisma.notification.createMany({
    data: [...visibleIds].map((userId) => ({
      userId,
      type: 'GROUP_MENTION',
      messageId,
      metadata: { kind: 'all' as const },
    })),
    skipDuplicates: true,
  });

  return result.count;
}
```

(prisma `Notification` 모델의 정확한 필드는 schema 확인. metadata가 Json이면 그대로, 아니면 string으로 변환)

- [ ] **A-2.2: chat-handler.ts의 메시지 전송 path에 호출 추가**

```bash
grep -n "fanoutGroupMentionNotifications" apps/api/src/socket/chat-handler.ts
```

기존 그룹 mention fanout 호출 위치 근처에 추가:

```ts
// @all mention 감지 + fanout (group mention과 별도)
const hasAllMention = /(^|\s)@all(\s|$)/.test(parsed.data.content);
if (hasAllMention) {
  try {
    await fanoutAllMentionNotifications({
      messageId: message.id,
      channelId: parsed.data.channelId,
      classId: channel.classId,
      isPrivateChannel: channel.isPrivate,
      senderId: socket.user.id,
    });
  } catch (err) {
    console.error('[chat-handler] @all fanout failed', err);
  }
}
```

import 추가:
```ts
import { fanoutAllMentionNotifications } from './fanout-all-mention.js';
```

- [ ] **A-2.3: typecheck**

```bash
pnpm typecheck
```

- [ ] **A-2.4: Commit**

```bash
git add apps/api/src/socket
git commit -m "feat(api): @all mention server fanout"
```

### Task A-3: 메시지 렌더 @all 시각화

**Files:**
- Modify: `apps/web/src/features/chat/components/MarkdownContent.tsx`

- [ ] **A-3.1: @all regex로 텍스트 변환**

ReactMarkdown components에 `p` 또는 transform 로직 추가. 그룹 멘션과 같은 오렌지 톤. 본 PR D와 충돌 회피 위해 `components.p`는 PR D 영역, regex transform은 별도.

가장 단순: ReactMarkdown 전 단계에서 `content`의 `@all`을 `[**@all**](#all)` 식 placeholder로 치환 X (단순 string 변환은 markdown spec 깸).

추천: `remark` plugin 또는 `rehype` plugin으로 `@all` text node를 `<span class="all-mention">` 변환. 또는 ReactMarkdown의 `components.text` override 없으니 `components.p`에서 children 순회. 

가장 안전: MarkdownContent의 `content` prop을 단순 wrapping — `@all`을 `<span style="...">@all</span>` HTML로 사전 변환 후 sanitize 옵션 조정. 단 rehype-sanitize 때문에 inline HTML 차단. 

실용: ReactMarkdown의 `components`에 `text`(또는 custom)로 transform 어려움. **deferred to backlog**. 본 PR에선 단순히 `@all` 텍스트 그대로 표시 (변환 없음) + 알림 fanout만 적용. 시각화는 다음 PR.

- [ ] **A-3.2: spec §11 success criteria 갱신 (시각화 deferred)**

spec §3 메시지 렌더 항목을 "본 PR: fanout만. 시각화는 후속 PR." 으로 메모.

- [ ] **A-3.3: Commit** (변경 없으면 skip)

해당 작업 변경 없으면 commit 안 함.

### Task A-4: PR 생성 + 머지 + deploy

- [ ] **A-4.1: push + PR**
- [ ] **A-4.2: CI 통과 후 자체 머지**
- [ ] **A-4.3: deploy (foreground + tee)**
- [ ] **A-4.4: 운영 검증** — 김강사 계정으로 `@all` 메시지 전송 → 학생 알림 받기 확인

---

## PR B — 채널 헤더 (툴팁 + 즐겨찾기 위치)

**Branch:** `feat/chat-header`

### Task B-1: Tooltip 컴포넌트 신규

**Files:**
- Create: `apps/web/src/components/ui/Tooltip.tsx`

- [ ] **B-1.1: Tooltip.tsx 작성** (spec §4 참조)

```tsx
'use client';

import { useState, type ReactNode } from 'react';

interface Props {
  text: string;
  children: ReactNode;
  delayMs?: number;
}

export function Tooltip({ text, children, delayMs = 200 }: Props) {
  const [shown, setShown] = useState(false);
  const [timer, setTimer] = useState<ReturnType<typeof setTimeout> | null>(null);

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => {
        if (timer) clearTimeout(timer);
        setTimer(setTimeout(() => setShown(true), delayMs));
      }}
      onMouseLeave={() => {
        if (timer) clearTimeout(timer);
        setShown(false);
      }}
    >
      {children}
      {shown && (
        <span className="pointer-events-none absolute top-full left-1/2 z-50 mt-1 -translate-x-1/2 whitespace-nowrap rounded bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 shadow-lg ring-1 ring-zinc-700">
          {text}
        </span>
      )}
    </span>
  );
}
```

- [ ] **B-1.2: typecheck + Commit**

```bash
pnpm typecheck
git add apps/web/src/components/ui/Tooltip.tsx
git commit -m "feat(web): Tooltip 컴포넌트 — 가벼운 hover guide"
```

### Task B-2: ChatPanel 우측 상단 버튼들에 Tooltip 적용

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx` (line ~180~260)

- [ ] **B-2.1: import + 각 버튼 Tooltip wrap**

```tsx
import { Tooltip } from '@/components/ui/Tooltip';

// 기존:
<button title="검색 (Ctrl+K)" ...>...</button>

// 변경:
<Tooltip text="검색 (Ctrl+K)">
  <button ...>...</button>
</Tooltip>
```

7개 버튼 모두 동일 패턴 적용. `title` 속성 제거.

대상 버튼 (현재 line):
- line 189 검색 (Ctrl+K)
- line 199 받은 편지함
- line 218 알림 켜기/끄기
- line 226 멤버 관리
- line 234 고정된 메시지
- line 242 멤버 목록
- line 252 그룹 관리

- [ ] **B-2.2: typecheck + Commit**

```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "fix(web): 채널 헤더 우측 7개 버튼 Tooltip 적용"
```

### Task B-3: 즐겨찾기 Star 위치 이동 + 흰색 톤

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`

- [ ] **B-3.1: 기존 line 209 Star 버튼 제거**

```bash
grep -n "isFavorited\|즐겨찾기" apps/web/src/features/chat/components/ChatPanel.tsx
```

해당 Star 버튼 통째 제거 (우측 그룹에서).

- [ ] **B-3.2: 채널명 영역(line ~170)에 Star 버튼 신규 배치**

```tsx
<div className="flex items-center gap-2">
  <h2 className="text-sm font-semibold text-white">{channelName}</h2>
  <Tooltip text={isFavorited ? '즐겨찾기 해제' : '즐겨찾기'}>
    <button
      onClick={handleToggleFavorite}
      className="rounded p-1 text-zinc-200 transition-colors hover:bg-zinc-700 hover:text-yellow-400"
      aria-label={isFavorited ? '즐겨찾기 해제' : '즐겨찾기'}
    >
      <Star size={16} fill={isFavorited ? 'currentColor' : 'none'} className={isFavorited ? 'text-yellow-400' : ''} />
    </button>
  </Tooltip>
  {channelDescription && <span ...>{channelDescription}</span>}
</div>
```

`handleToggleFavorite` 등 기존 핸들러는 그대로 사용.

- [ ] **B-3.3: typecheck + Commit**

```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "fix(web): 즐겨찾기 star 채널명 좌측으로 이동 + 흰색 톤"
```

### Task B-4: PR + deploy

- [ ] **B-4.1: push + PR**
- [ ] **B-4.2: CI 통과 후 자체 머지**
- [ ] **B-4.3: deploy + 운영 검증**

---

## PR C — 사이드바 DM (디자인 + 정렬)

**Branch:** `feat/sidebar-dm-redesign`

### Task C-1: DM 항목 1줄 디자인

**Files:**
- Modify: `apps/web/src/components/layout/Sidebar.tsx` (line ~349)

- [ ] **C-1.1: DM 항목 jsx 단순화**

```bash
grep -n "sortedDmList.map" apps/web/src/components/layout/Sidebar.tsx
```

기존 2줄 (avatar + 이름 + 미리보기)을 1줄로:

```tsx
<button
  onClick={() => onDmSelect?.(dm.channelId, dm.otherUser.name)}
  className={`flex w-full items-center gap-1.5 rounded px-2 py-1.5 pr-7 text-[13px] transition-all duration-150 ${
    selectedChannelId === dm.channelId
      ? 'bg-[#3a3c42] text-white'
      : hasDmUnread
        ? 'font-semibold text-white hover:bg-[#35373c]'
        : 'text-zinc-500 hover:bg-[#35373c] hover:text-zinc-300'
  }`}
>
  <AvatarWithStatus userId={dm.otherUser.id} name={dm.otherUser.name} avatarUrl={dm.otherUser.avatarUrl} status={getUserStatus?.(dm.otherUser.id)} size="sm" />
  <span className="flex-1 truncate text-left">{dm.otherUser.name}</span>
  {hasDmUnread && (
    <span className="min-w-[18px] rounded-full bg-[#f04747] px-1.5 text-center text-[10px] font-bold text-white">
      {dmUnread > 99 ? '99+' : dmUnread}
    </span>
  )}
</button>
```

(기존 미리보기 div 제거)

- [ ] **C-1.2: Commit**

```bash
git add apps/web/src/components/layout/Sidebar.tsx
git commit -m "fix(web): 사이드바 dm 1줄 디자인 — 미리보기 제거"
```

### Task C-2: unread 우선 정렬

**Files:**
- Modify: `apps/web/src/components/layout/Sidebar.tsx`

- [ ] **C-2.1: sortedDmList useMemo 변경**

```bash
grep -n "sortedDmList" apps/web/src/components/layout/Sidebar.tsx
```

기존:
```tsx
const sortedDmList = useMemo(
  () => [...dmList].sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()),
  [dmList],
);
```

변경:
```tsx
const sortedDmList = useMemo(() => [...dmList].sort((a, b) => {
  const aUnread = (unreadCounts.get(a.channelId) ?? 0) > 0 ? 1 : 0;
  const bUnread = (unreadCounts.get(b.channelId) ?? 0) > 0 ? 1 : 0;
  if (aUnread !== bUnread) return bUnread - aUnread;
  return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
}), [dmList, unreadCounts]);
```

- [ ] **C-2.2: typecheck + Commit**

```bash
pnpm typecheck
git add apps/web/src/components/layout/Sidebar.tsx
git commit -m "fix(web): 사이드바 dm unread 우선 정렬"
```

### Task C-3: PR + deploy

- [ ] **C-3.1: push + PR + 머지 + deploy + 검증**

---

## PR D — 줄바꿈 렌더 fix

**Branch:** `fix/markdown-empty-paragraph`

### Task D-1: MarkdownContent empty p override

**Files:**
- Modify: `apps/web/src/features/chat/components/MarkdownContent.tsx`

- [ ] **D-1.1: 현재 components 객체 위치 확인**

```bash
grep -n "components={{" apps/web/src/features/chat/components/MarkdownContent.tsx
```

- [ ] **D-1.2: `p` override 추가**

`components={{ ... }}` 안에 추가:

```tsx
p({ children, ...props }) {
  // Shift+Enter 2회 등으로 만들어진 빈 paragraph도 시각 공간 확보
  return <p {...props} className="empty:min-h-[1em]">{children}</p>;
},
```

`empty:min-h-[1em]` Tailwind selector — children 없는 p에만 min-height 적용.

기존 `pre`, `code` 등 components는 그대로 유지.

- [ ] **D-1.3: typecheck + Commit**

```bash
pnpm typecheck
git add apps/web/src/features/chat/components/MarkdownContent.tsx
git commit -m "fix(web): markdown 빈 paragraph 시각 공간 확보 — 줄바꿈 렌더"
```

### Task D-2: 운영 검증

- [ ] **D-2.1: ChatInput에서 Shift+Enter 2회 → 메시지 전송 → 채팅창 본문에 빈 줄 시각적으로 확인**
- [ ] **D-2.2: 3회 → 빈 줄 2개**

CSS만으로 안 되면 (예: react-markdown이 빈 p 자체 미렌더):
- jsonToMarkdown 보강: 빈 paragraph 감지 시 zero-width space 추가 (`​`) → markdown spec상 paragraph가 보장됨

### Task D-3: PR + deploy

- [ ] **D-3.1: push + PR + 머지 + deploy + 검증**

---

## 통합 작업 순서

PR A·C·D는 동시 진행 가능. PR B는 ChatPanel.tsx 단독이라 단독 진행 또는 다른 세션이 같은 파일 안 만질 때.

권장 순서:
1. PR D (가장 작음, 즉시 효과 visible)
2. PR C (사용자 즉시 영향, 작음)
3. PR B (헤더 개선, 중간)
4. PR A (가장 큼, backend + frontend)

각 PR 머지 후 deploy 또는 1회 deploy에 4개 묶기 — 사용자 결정.

## Self-Review

**Spec coverage:**
- spec §3 PR A → Task A-1·A-2 ✓ (A-3 시각화는 deferred)
- spec §4 PR B → Task B-1·B-2·B-3 ✓
- spec §5 PR C → Task C-1·C-2 ✓
- spec §6 PR D → Task D-1·D-2 ✓

**Placeholder scan:**
- Task A-3: "변경 없으면 skip" 명시 — placeholder 아님
- Task D-2.2 fallback (jsonToMarkdown 보강): 검증 단계에서 결정 — placeholder 아님

**Type consistency:**
- `MentionItem` 타입 (A-1) — 기존 ChatInput 코드에서 가져옴
- `fanoutAllMentionNotifications` (A-2) — 기존 group-mention-fanout 패턴
- `Tooltip` props (B-1) — spec과 일치
- `sortedDmList` 시그니처 (C-2) — `unreadCounts` 의존성 추가

이슈 없음.
