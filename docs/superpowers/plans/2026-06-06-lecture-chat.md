# 강의 중 채팅 (Lecture Chat) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 강의(Lecture)에 입장하지 않은 닫힘 상태에서도, 그리고 입장 중에도 텍스트 채팅을 쓸 수 있게 한다. 클래스당 `LECTURE` 전용 채널 1개(사이드바 숨김)를 강의 화면 우측 패널(데스크톱)/바텀시트(모바일)로 노출한다.

**Architecture:** 강의는 채널이 아닌 standalone LiveKit 룸이므로, 검증된 `ChatPanel`을 **embedded 모드**로 강의 뷰(`VideoPanel`)에 임베드한다. 강의 채널은 강의 뷰 진입 시 전용 엔드포인트에서 lazy get-or-create한다. 강의 미개시(닫힘)에도 prejoin 랜딩을 상시 진입 가능하게 하고 입장 버튼만 `lectureOpen`으로 게이팅한다.

**Tech Stack:** Next.js 14 App Router, Prisma(PostgreSQL), Socket.io, React, Tailwind, vitest. 재사용: `ChatPanel`/`useMessages`/`MessageList`/`ChatInput`, `MobileBottomSheet`(#229), `useLectureStatus`.

**설계 문서:** `docs/superpowers/specs/2026-06-06-lecture-chat-design.md`

---

## 파일 구조 (생성/수정)

- **수정** `prisma/schema.prisma` — `ChannelType` enum에 `LECTURE` 추가
- **생성** `prisma/migrations/<ts>_add_lecture_channel_type/migration.sql` — enum 값 추가 (⚠️ Review Gate)
- **수정** `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts` — 사이드바 목록에서 `LECTURE` 제외
- **수정** `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` — `LECTURE` 채널은 멘션 fanout/푸시 skip
- **생성** `apps/web/src/lib/lecture-chat-channel.ts` — `getOrCreateLectureChannel(classId)` 순수 서버 헬퍼 + 테스트
- **생성** `apps/web/src/app/api/v1/classes/[classId]/lecture/chat-channel/route.ts` — GET: 수강 게이트 + get-or-create → `{ channelId }`
- **수정** `apps/web/src/components/layout/sidebars/LectureEntry.tsx` — 닫힘에도 클릭 가능(상시 `/video` 진입)
- **수정** `apps/web/src/features/video/components/LecturePrejoin.tsx` — 입장 버튼 게이팅 prop(`canJoin`/`disabledReason`)
- **수정** `apps/web/src/features/video/components/VideoPanel.tsx` — 학생+닫힘 랜딩, 강의 뷰에 채팅 임베드 레이아웃
- **생성** `apps/web/src/features/video/components/LectureChatDock.tsx` — 강의 채팅 dock(데스크톱 우측 패널 + 모바일 시트 토글). 내부에서 `ChatPanel embedded` 렌더
- **수정** `apps/web/src/features/chat/components/ChatPanel.tsx` — `embedded?: boolean` prop(헤더 chrome 숨김, 메시지+입력만)

---

## Phase 0 — DB 마이그레이션 (⚠️ Review Gate: 오너 승인 후 적용)

> CONSTITUTION/CLAUDE.md상 Prisma 마이그레이션은 금지/Review Gate 영역. 아래 Task 1은 **스키마/마이그레이션 파일 작성까지**만 하고, **`prisma migrate deploy`(운영 적용)는 오너 승인 후** 별도 단계로 실행한다. 로컬 검증은 dev DB에서만.

### Task 1: ChannelType에 LECTURE 추가

**Files:**
- Modify: `prisma/schema.prisma` (enum ChannelType)
- Create: `prisma/migrations/<timestamp>_add_lecture_channel_type/migration.sql`

- [ ] **Step 1: enum에 값 추가**

`prisma/schema.prisma`의 enum을 수정:
```prisma
enum ChannelType {
  TEXT
  ANNOUNCEMENT
  DM
  VOICE
  LECTURE
}
```

- [ ] **Step 2: 마이그레이션 파일 생성 (오프라인)**

워크트리엔 DB가 없으므로 `prisma migrate diff`로 SQL을 생성하거나 수기로 작성. PostgreSQL enum 값 추가는 additive:
```sql
-- migration.sql
ALTER TYPE "ChannelType" ADD VALUE IF NOT EXISTS 'LECTURE';
```
(참고: `ADD VALUE`는 트랜잭션 밖에서 실행되어야 함 — Prisma migrate는 자동 처리.)

- [ ] **Step 3: prisma client 재생성 + 타입 확인**

Run: `pnpm --filter @campfire/db exec prisma generate` (또는 워크트리 루트 `pnpm exec prisma generate --schema prisma/schema.prisma`)
Expected: 성공. `ChannelType.LECTURE` 타입 사용 가능.

- [ ] **Step 4: 커밋(적용은 보류)**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(db): ChannelType에 LECTURE 추가 (마이그레이션, 적용은 오너 승인 후)"
```

> ⚠️ **운영 적용은 여기서 하지 않는다.** 배포 파이프라인의 `prisma migrate deploy`가 오너 승인 후 실행되게 ESCALATION에 기록.

---

## Phase 1 — 백엔드 (채널 생성·노출·알림)

### Task 2: getOrCreateLectureChannel 헬퍼

**Files:**
- Create: `apps/web/src/lib/lecture-chat-channel.ts`
- Test: `apps/web/src/lib/__tests__/lecture-chat-channel.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```ts
// lecture-chat-channel.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { getOrCreateLectureChannel } from '../lecture-chat-channel';

const mockPrisma = {
  channel: {
    findFirst: vi.fn(),
    create: vi.fn(),
  },
};
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

beforeEach(() => { vi.clearAllMocks(); });

describe('getOrCreateLectureChannel', () => {
  it('기존 LECTURE 채널이 있으면 그 id 반환(생성 안 함)', async () => {
    mockPrisma.channel.findFirst.mockResolvedValue({ id: 'ch-lec' });
    const id = await getOrCreateLectureChannel('class-1');
    expect(id).toBe('ch-lec');
    expect(mockPrisma.channel.create).not.toHaveBeenCalled();
  });

  it('없으면 생성 후 id 반환', async () => {
    mockPrisma.channel.findFirst.mockResolvedValueOnce(null);
    mockPrisma.channel.create.mockResolvedValue({ id: 'ch-new' });
    const id = await getOrCreateLectureChannel('class-1');
    expect(mockPrisma.channel.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ classId: 'class-1', type: 'LECTURE', isPrivate: false }) }),
    );
    expect(id).toBe('ch-new');
  });

  it('생성 레이스(유니크 위반) 시 재조회해 기존 id 반환', async () => {
    mockPrisma.channel.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'ch-race' });
    mockPrisma.channel.create.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    const id = await getOrCreateLectureChannel('class-1');
    expect(id).toBe('ch-race');
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd apps/web && pnpm exec vitest run src/lib/__tests__/lecture-chat-channel.test.ts`
Expected: FAIL — 모듈 없음.

- [ ] **Step 3: 헬퍼 구현**

```ts
// apps/web/src/lib/lecture-chat-channel.ts
import { prisma } from '@/lib/prisma';

const LECTURE_CHANNEL_NAME = '강의 채팅';

/**
 * 클래스의 강의 전용(LECTURE) 채널을 get-or-create. lectureOpen에 의존하지 않는다.
 * 동시 호출 레이스는 유니크 위반(P2002) catch 후 재조회로 흡수(클래스당 1개 보장).
 */
export async function getOrCreateLectureChannel(classId: string): Promise<string> {
  const existing = await prisma.channel.findFirst({ where: { classId, type: 'LECTURE' }, select: { id: true } });
  if (existing) return existing.id;
  try {
    const created = await prisma.channel.create({
      data: { classId, type: 'LECTURE', name: LECTURE_CHANNEL_NAME, isPrivate: false, position: 0 },
      select: { id: true },
    });
    return created.id;
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') {
      const again = await prisma.channel.findFirst({ where: { classId, type: 'LECTURE' }, select: { id: true } });
      if (again) return again.id;
    }
    throw e;
  }
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `cd apps/web && pnpm exec vitest run src/lib/__tests__/lecture-chat-channel.test.ts`
Expected: PASS (3 tests)

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/lib/lecture-chat-channel.ts apps/web/src/lib/__tests__/lecture-chat-channel.test.ts
git commit -m "feat(lecture): getOrCreateLectureChannel 헬퍼 + 테스트"
```

### Task 3: 강의 채널 엔드포인트

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/lecture/chat-channel/route.ts`

- [ ] **Step 1: 라우트 구현 (기존 lecture/open 라우트의 인증·권한 패턴을 따른다)**

기존 `apps/web/src/app/api/v1/classes/[classId]/groups/suggestions/route.ts`의 `auth()` + `canViewClass()` 패턴을 그대로 사용:
```ts
// route.ts
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';
import { canViewClass } from '@/lib/group-permissions';
import { getOrCreateLectureChannel } from '@/lib/lecture-chat-channel';

type Ctx = { params: Promise<{ classId: string }> };

export const GET = withErrorHandler(async (_req: NextRequest, ctx: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await ctx.params;
  if (!(await canViewClass(session.user.id, session.user.role, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not authorized' } }, { status: 403 });
  }
  const channelId = await getOrCreateLectureChannel(classId);
  return NextResponse.json({ data: { channelId } });
});
```

- [ ] **Step 2: 타입/린트 확인**

Run: `cd apps/web && pnpm exec tsc --noEmit 2>&1 | grep -c "error TS"` → `0`
Run: `pnpm exec eslint "src/app/api/v1/classes/[classId]/lecture/chat-channel/route.ts"` → exit 0

- [ ] **Step 3: 커밋**

```bash
git add "apps/web/src/app/api/v1/classes/[classId]/lecture/chat-channel/route.ts"
git commit -m "feat(lecture): 강의 채팅 채널 get-or-create 엔드포인트"
```

### Task 4: 사이드바 채널 목록에서 LECTURE 제외

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/channels/route.ts` (line 39 부근, `type: { not: 'DM' }`)

- [ ] **Step 1: 필터 수정**

`where`의 `type: { not: 'DM' }` → `type: { notIn: ['DM', 'LECTURE'] }` (VOICE는 사이드바 유지하므로 제외하지 않음):
```ts
    where: {
      classId,
      type: { notIn: ['DM', 'LECTURE'] },
      // ...기존 조건 유지
    },
```

- [ ] **Step 2: 기존 채널 테스트 회귀 + 타입 확인**

Run: `cd apps/web && pnpm exec vitest run "src/app/api/v1/classes"` → 전부 PASS
Run: `pnpm exec tsc --noEmit 2>&1 | grep -c "error TS"` → `0`

- [ ] **Step 3: 커밋**

```bash
git add "apps/web/src/app/api/v1/classes/[classId]/channels/route.ts"
git commit -m "feat(lecture): 사이드바 채널 목록에서 LECTURE 채널 제외"
```

### Task 5: LECTURE 채널 메시지는 멘션 fanout/푸시 skip

**Files:**
- Modify: `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` (line 280-283 fanout 블록)

- [ ] **Step 1: 기존 fanout 블록 확인**

현재(대략):
```ts
await Promise.all([
  fanoutGroupMentions(fanoutCtx, validGroupIds),
  fanoutUserMentions(fanoutCtx, mentionedUserIds),
]);
if (mentionsEveryone) await fanoutAllMentions(fanoutCtx);
```

- [ ] **Step 2: LECTURE 가드 추가 (라이브형 — 알림 없음)**

`channel.type`은 이미 동일 스코프에서 사용 가능(line 37, 188, 307). fanout 블록 전체를 가드:
```ts
if (channel.type !== 'LECTURE') {
  await Promise.all([
    fanoutGroupMentions(fanoutCtx, validGroupIds),
    fanoutUserMentions(fanoutCtx, mentionedUserIds),
  ]);
  if (mentionsEveryone) await fanoutAllMentions(fanoutCtx);
}
```

- [ ] **Step 3: 메시지 라우트 테스트 회귀 + 타입**

Run: `cd apps/web && pnpm exec vitest run "src/app/api/v1/channels/[channelId]/messages"` → PASS
Run: `pnpm exec tsc --noEmit 2>&1 | grep -c "error TS"` → `0`

- [ ] **Step 4: 커밋**

```bash
git add "apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts"
git commit -m "feat(lecture): LECTURE 채널 메시지는 멘션 fanout/푸시 skip(라이브형)"
```

---

## Phase 2 — 강의 입장 게이팅 (랜딩 상시 진입)

### Task 6: LectureEntry — 닫힘에도 클릭 가능

**Files:**
- Modify: `apps/web/src/components/layout/sidebars/LectureEntry.tsx`

- [ ] **Step 1: clickable 항상 true로 변경 (상태 표시는 유지)**

`const clickable = open || canOpen;` → 제거하고 버튼을 항상 클릭 가능하게:
```tsx
      <button
        type="button"
        onClick={() => router.push(`/c/${classId}/video`)}
        className="flex w-full items-center gap-2 rounded-lg border border-[#ff60008c] bg-surface-raised px-3 py-2.5 text-sm font-semibold text-foreground-strong shadow-sm transition-colors hover:bg-hover dark:border-0 dark:bg-gradient-to-r dark:from-[#2b2d31] dark:to-[#26282d] dark:shadow-none dark:hover:from-[#33363c] dark:hover:to-[#2c2e35]"
        aria-label={open ? '강의 입장' : '강의 (채팅 가능, 입장은 강의 시작 후)'}
      >
```
(`disabled`/`enabled:` 변형 제거. LIVE/열기/준비 중 배지 JSX는 그대로 둔다 — 상태 표시 유지.)

- [ ] **Step 2: 타입/린트**

Run: `cd apps/web && pnpm exec tsc --noEmit 2>&1 | grep -c "error TS"` → `0`
Run: `pnpm exec eslint src/components/layout/sidebars/LectureEntry.tsx` → exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/components/layout/sidebars/LectureEntry.tsx
git commit -m "feat(lecture): 강의 버튼 닫힘에도 클릭 가능(채팅 접근 위해 /video 진입 허용)"
```

### Task 7: LecturePrejoin — 입장 버튼 게이팅 prop

**Files:**
- Modify: `apps/web/src/features/video/components/LecturePrejoin.tsx`

- [ ] **Step 1: prop 추가**

Props 인터페이스에 추가:
```tsx
  /** false면 입장 버튼 비활성(강의 미개시 등). 기본 true. */
  canJoin?: boolean;
  /** 입장 버튼 비활성 사유 안내문(canJoin=false일 때 버튼 아래 표시). */
  disabledReason?: string;
```
함수 시그니처 구조분해에 `canJoin = true, disabledReason` 추가.

- [ ] **Step 2: 버튼 게이팅 + 안내 (line 216 부근)**

```tsx
      {!canJoin && disabledReason && (
        <p className="text-xs text-muted-foreground">{disabledReason}</p>
      )}
      <button type="button" onClick={handleJoin} disabled={isConnecting || !canJoin}
        className="rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50">
        {isConnecting ? '연결 중...' : joinLabel ?? (mode === 'open' ? '강의 열기 및 참여' : '강의 참여')}
      </button>
```

- [ ] **Step 3: 타입/린트**

Run: `cd apps/web && pnpm exec tsc --noEmit 2>&1 | grep -c "error TS"` → `0`
Run: `pnpm exec eslint src/features/video/components/LecturePrejoin.tsx` → exit 0

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/video/components/LecturePrejoin.tsx
git commit -m "feat(lecture): LecturePrejoin 입장 버튼 게이팅(canJoin/disabledReason)"
```

### Task 8: VideoPanel — 학생+닫힘 랜딩으로 교체

**Files:**
- Modify: `apps/web/src/features/video/components/VideoPanel.tsx` (line 157-164 블록)

- [ ] **Step 1: 차단 화면 → 입장 비활성 prejoin 랜딩**

`if (!isLectureMod && !lectureOpen)` 블록 교체:
```tsx
  // 비모더레이터 + 닫힘 → 랜딩(미디어 설정)은 보여주되 입장 버튼 비활성. 강의 열리면 자동 활성.
  if (!isLectureMod && !lectureOpen) {
    return (
      <LecturePrejoin
        isConnecting={isConnecting}
        error={error}
        canJoin={false}
        disabledReason="모더레이터가 강의를 열면 입장할 수 있습니다."
        onJoin={() => onConnect(classId)}
      />
    );
  }
```
(채팅 dock은 Task 10에서 이 뷰를 감싸는 레이아웃으로 추가한다. 여기선 입장 게이팅만.)

- [ ] **Step 2: 타입/린트**

Run: `cd apps/web && pnpm exec tsc --noEmit 2>&1 | grep -c "error TS"` → `0`

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/video/components/VideoPanel.tsx
git commit -m "feat(lecture): 학생+닫힘 강의 화면을 입장 비활성 prejoin 랜딩으로"
```

---

## Phase 3 — 채팅 임베드 (ChatPanel embedded + dock)

### Task 9: ChatPanel embedded 모드

**Files:**
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx`

- [ ] **Step 1: prop 추가**

Props 인터페이스에 `embedded?: boolean;` 추가, 구조분해에 `embedded = false`.
의미: 강의 dock 등에 임베드될 때 **채널 헤더(검색/멤버/핀/스레드/알림벨/즐겨찾기/햄버거 등 chrome)를 숨기고** 메시지 리스트 + 입력창만 렌더. 우측 사이드 패널(멤버/핀/스레드)도 비활성.

- [ ] **Step 2: 헤더 chrome 조건부 숨김**

ChatPanel 상단 헤더 블록(채널명 + 액션 버튼들, 대략 `<header>`/툴바 영역)을 `{!embedded && ( ... )}`로 감싼다. 메시지 영역(`<MessageList .../>`)과 입력(`<ChatInput .../>`)은 항상 렌더. 우측 패널 토글 상태(멤버/핀/스레드/멘션함)는 `embedded`면 열지 않음(렌더 가드 `{!embedded && isMemberPanelOpen && ...}` 식). 타이핑 인디케이터·답장 프리뷰는 유지.

> 구현자 노트: ChatPanel은 큰 파일이다. `embedded`는 **헤더 툴바와 우측 보조 패널만** 숨기는 additive 가드다. MessageList/ChatInput의 기존 props는 그대로 전달. 라우팅·URL 의존 로직은 건드리지 않는다(강의 dock은 channelId를 prop으로 직접 주입).

- [ ] **Step 3: 기존 ChatPanel(비임베드) 회귀 + 타입**

Run: `cd apps/web && pnpm exec vitest run src/features/chat` → PASS
Run: `pnpm exec tsc --noEmit 2>&1 | grep -c "error TS"` → `0`

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/chat/components/ChatPanel.tsx
git commit -m "feat(chat): ChatPanel embedded 모드(헤더 chrome·보조패널 숨김)"
```

### Task 10: LectureChatDock — 강의 채널 로드 + 데스크톱 패널/모바일 시트

**Files:**
- Create: `apps/web/src/features/video/components/LectureChatDock.tsx`

- [ ] **Step 1: dock 컴포넌트 구현**

강의 채널 id를 엔드포인트에서 받아 `ChatPanel embedded`를 렌더. 데스크톱=우측 패널, 모바일=토글 버튼+`MobileBottomSheet`.
```tsx
'use client';
import { useEffect, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { MessageSquare } from 'lucide-react';
import { ChatPanel } from '@/features/chat/components/ChatPanel';
import { MobileBottomSheet } from '@/features/voice/components/MobileBottomSheet';

interface Props {
  classId: string;
  socket: Socket | null;
  currentUserId: string;
  currentClassRole: string;
}

export function LectureChatDock({ classId, socket, currentUserId, currentClassRole }: Props) {
  const [channelId, setChannelId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch(`/api/v1/classes/${classId}/lecture/chat-channel`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (!cancelled && j?.data?.channelId) setChannelId(j.data.channelId); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [classId]);

  if (!channelId) return null;

  const chat = (
    <ChatPanel
      embedded
      channelId={channelId}
      channelName="강의 채팅"
      classId={classId}
      socket={socket}
      currentUserId={currentUserId}
      currentClassRole={currentClassRole}
    />
  );

  return (
    <>
      {/* 데스크톱: 우측 고정 패널 */}
      <aside className="hidden md:flex md:w-80 md:shrink-0 md:flex-col md:border-l border-[#202225]">
        {chat}
      </aside>
      {/* 모바일: 토글 버튼 + 바텀시트 */}
      <button type="button" onClick={() => setSheetOpen(true)}
        aria-label="강의 채팅 열기"
        className="md:hidden fixed bottom-4 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-orange-600 text-white shadow-lg active:bg-orange-500">
        <MessageSquare size={20} />
      </button>
      {sheetOpen && (
        <div className="md:hidden">
          <MobileBottomSheet title="강의 채팅" onClose={() => setSheetOpen(false)}>
            <div className="h-[70vh]">{chat}</div>
          </MobileBottomSheet>
        </div>
      )}
    </>
  );
}
```

> 구현자 노트: `ChatPanel`의 정확한 필수 props는 `ChatPanel.tsx` Props 인터페이스를 확인해 맞춘다(여기 나열한 것 + 누락 시 추가). `MobileBottomSheet`의 props 시그니처(`title`/`onClose`/children)도 `apps/web/src/features/voice/components/MobileBottomSheet.tsx` 확인. `currentUser` name이 필요하면 dock 내부에서 `useSession()`으로 보완.

- [ ] **Step 2: 타입/린트**

Run: `cd apps/web && pnpm exec tsc --noEmit 2>&1 | grep -c "error TS"` → `0`
Run: `pnpm exec eslint src/features/video/components/LectureChatDock.tsx` → exit 0

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/video/components/LectureChatDock.tsx
git commit -m "feat(lecture): LectureChatDock(데스크톱 우측 패널 + 모바일 시트)"
```

### Task 11: VideoPanel에 dock 임베드(랜딩·입장 양쪽)

**Files:**
- Modify: `apps/web/src/features/video/components/VideoPanel.tsx`

- [ ] **Step 1: 강의 뷰 출력을 dock과 함께 감싸기**

VideoPanel이 반환하는 강의 화면(모더레이터 open-랜딩 / 학생-닫힘 랜딩 / 일반 prejoin / 연결된 VideoRoom)을 좌측 컨텐츠로 두고, 우측에 `LectureChatDock`을 항상 함께 렌더하는 레이아웃으로 감싼다. 가장 단순한 방법: 각 return을 공통 래퍼 함수로 감싼다.
```tsx
  const withChat = (main: React.ReactNode) => (
    <div className="flex h-full min-h-0">
      <div className="flex min-w-0 flex-1 flex-col">{main}</div>
      <LectureChatDock classId={classId} socket={socket} currentUserId={currentUserId} currentClassRole={currentClassRole} />
    </div>
  );
```
그리고 강의 관련 return들을 `return withChat(<LecturePrejoin ... />)`, `return withChat(<연결된 VideoRoom 레이아웃 />)` 형태로 감싼다. (단, `if (!classId) return null;`·`if (!isActiveTab) return null;` 같은 가드는 그대로.)

> 구현자 노트: `classId`가 null이 아닐 때만 dock 렌더(엔드포인트 호출에 classId 필요). 연결된 강의(`connection` 있는 분기)의 기존 레이아웃에도 동일 래퍼 적용해 입장 후에도 채팅 유지. 모바일에서 dock의 시트 버튼이 강의 컨트롤바와 겹치지 않게 위치(`bottom-4 right-4`) 확인.

- [ ] **Step 2: 타입/린트 + chat/video 테스트 회귀**

Run: `cd apps/web && pnpm exec tsc --noEmit 2>&1 | grep -c "error TS"` → `0`
Run: `pnpm exec vitest run src/features/chat src/features/video` → PASS

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/features/video/components/VideoPanel.tsx
git commit -m "feat(lecture): 강의 뷰(랜딩·입장)에 LectureChatDock 임베드"
```

---

## Phase 4 — 통합 검증 & 수동 QA

### Task 12: 전체 검증

- [ ] **Step 1: 전체 typecheck/lint/test**

Run: `cd apps/web && pnpm exec tsc --noEmit 2>&1 | grep -c "error TS"` → `0`
Run: `pnpm exec eslint src/` → exit 0 (신규/수정 파일 무경고)
Run: `pnpm exec vitest run src/features/chat src/features/video src/lib "src/app/api/v1/classes" "src/app/api/v1/channels"` → 전부 PASS

- [ ] **Step 2: 수동 QA 체크리스트(운영/로컬, 데스크톱+모바일)**

  - [ ] 닫힘 상태: 학생이 사이드바 강의 버튼 클릭 → 랜딩 진입, 입장 버튼 비활성+안내, **우측 채팅 패널에서 채팅 가능**
  - [ ] 모더레이터가 강의 열기 → 학생 입장 버튼 **자동 활성화**(새로고침 없이)
  - [ ] 입장(연결) 후에도 우측 채팅 유지, 메시지 송수신 정상
  - [ ] 강의 채널이 **사이드바 채널 목록에 안 보임**
  - [ ] 강의 채팅에서 @멘션/@all 보내도 **푸시·unread 배지 없음**(라이브형)
  - [ ] 모바일: 채팅 버튼 → 바텀시트로 채팅, 강의 영상/컨트롤바와 겹침 없음
  - [ ] 데스크톱 일반 채널/DM 채팅은 영향 없음(회귀)

- [ ] **Step 3: 마이그레이션 적용(오너 승인 후)**

배포 파이프라인에서 `prisma migrate deploy` 실행(오너 승인). 운영 DB에 `LECTURE` enum 반영 확인.

---

## Self-Review 메모
- 스펙 커버리지: 채널 모델/생성(Task 1-3), 사이드바 숨김(Task 4), 알림 억제(Task 5), 랜딩 상시 진입(Task 6-8), 채팅 임베드+모바일 시트(Task 9-11), 검증(Task 12) — 스펙 전 항목 대응.
- Review Gate: Task 1(마이그레이션) 작성/적용 분리, 적용은 오너 승인.
- 재사용: ChatPanel(embedded)·MobileBottomSheet·useLectureStatus·LecturePrejoin 재사용으로 신규 코드 최소화.
- 미세 미확정(구현 시 파일 확인): ChatPanel/MobileBottomSheet 정확한 props, 연결된 강의 레이아웃에 withChat 적용 지점. 해당 task에 "구현자 노트"로 명시.
