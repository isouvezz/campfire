# 캠프파이어 스포트라이트 튜토리얼 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 신규 사용자가 첫 로그인 시 핵심 동선(채널·강의 입장·채팅·멘션·내 활동)을 스포트라이트(나머지 dim) 투어로 1회 자동 학습하고, 이후 설정에서 재생할 수 있게 한다.

**Architecture:** driver.js로 스포트라이트 투어를 구동. 스텝은 순수 설정(`steps.ts`), 자동시작/저장은 오케스트레이션 훅(`useTutorial`)이 AppShell에서 담당. "봤음"은 서버 `User.tutorialSeenAt`에 저장(기기 간 동기), 전용 경량 엔드포인트 `/api/v1/me/tutorial`(GET/PATCH)로 읽고 쓴다. 대상 요소엔 `data-tour` 속성(additive)을 부착.

**Tech Stack:** Next.js 14 App Router, TypeScript strict, Prisma, NextAuth(`auth()`), driver.js, Tailwind(디자인 토큰/다크·라이트), vitest.

**Spec:** `docs/superpowers/specs/2026-06-10-tutorial-spotlight-design.md`

---

## 파일 구조

| 파일 | 책임 | 신규/수정 |
|---|---|---|
| `apps/web/package.json` | driver.js 의존성 | 수정 |
| `prisma/schema.prisma` | `User.tutorialSeenAt` 컬럼 | 수정 |
| `prisma/migrations/<ts>_add_user_tutorial_seen_at/migration.sql` | 마이그레이션(오프라인 생성) | 신규 |
| `apps/web/src/app/api/v1/me/tutorial/route.ts` | GET(봤음 여부)·PATCH(봤음 기록) | 신규 |
| `apps/web/src/app/api/v1/me/tutorial/__tests__/route.test.ts` | 라우트 단위테스트 | 신규 |
| `apps/web/src/features/tutorial/steps.ts` | 스텝 정의(순수, 역할 조건부) | 신규 |
| `apps/web/src/features/tutorial/__tests__/steps.test.ts` | 스텝 단위테스트 | 신규 |
| `apps/web/src/features/tutorial/useTutorial.ts` | 자동시작 판정·구동·필터·저장 | 신규 |
| `apps/web/src/features/tutorial/__tests__/useTutorial.test.ts` | 훅 로직 단위테스트 | 신규 |
| `apps/web/src/features/tutorial/tutorial.css` | driver.js 토큰 테마(다크/라이트) | 신규 |
| `apps/web/src/components/layout/sidebars/ChatSidebar.tsx` | `data-tour="channel-sidebar"` | 수정 |
| `apps/web/src/components/layout/sidebars/LectureEntry.tsx` | `data-tour="lecture-entry"` | 수정 |
| `apps/web/src/features/chat/components/ChatPanel.tsx` | `data-tour="activity-button"` | 수정 |
| `apps/web/src/components/layout/AppShell.tsx` | `useTutorial()` 마운트 | 수정 |
| `apps/web/src/components/ui/ProfileSettingsModal.tsx` | "튜토리얼 다시 보기" 버튼 | 수정 |

> ChatInput 폼은 이미 `id="chat-input-form"`이 있어 스텝3/4는 `#chat-input-form` selector 재사용(부착 불필요). composeMode 에디터에는 id가 붙지 않는 비-compose 폼만 대상이므로 추가 가드 불필요(자동메시지 에디터는 AppShell 밖).

---

## Task 1: driver.js 의존성 + 테마 CSS

**Files:**
- Modify: `apps/web/package.json`
- Create: `apps/web/src/features/tutorial/tutorial.css`

- [ ] **Step 1: driver.js 설치**

```bash
cd /Users/simu/Documents/GitHub/campfire/.claude/worktrees/focusfix
pnpm --filter @campfire/web add driver.js
```
Expected: `apps/web/package.json` dependencies에 `"driver.js": "^1.x"` 추가, lockfile 갱신.

- [ ] **Step 2: 테마 CSS 작성 (디자인 토큰, 다크 불가침)**

`apps/web/src/features/tutorial/tutorial.css`:
```css
/* driver.js 팝오버/오버레이를 캠프파이어 디자인 토큰으로 테마.
   다크는 origin 유지(토큰 변수만 사용), 라이트는 라이트 토큰값으로 자동 반영. */
.driver-popover.campfire-tour {
  background: var(--modal, #1f2023);
  color: var(--foreground, #e8e8e8);
  border: 1px solid var(--control, #3a3b3f);
  border-radius: 0.75rem;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.35);
  max-width: 320px;
}
.driver-popover.campfire-tour .driver-popover-title { font-weight: 700; font-size: 0.95rem; }
.driver-popover.campfire-tour .driver-popover-description { color: var(--muted-foreground, #b6b6b6); font-size: 0.85rem; }
.driver-popover.campfire-tour .driver-popover-progress-text { color: var(--subtle-foreground, #8a8a8a); font-size: 0.72rem; }
.driver-popover.campfire-tour button {
  background: var(--control, #3a3b3f);
  color: var(--foreground, #e8e8e8);
  border-radius: 0.5rem;
  text-shadow: none;
  border: none;
}
.driver-popover.campfire-tour .driver-popover-next-btn {
  background: #f97316; /* campfire orange — 라이트/다크 공통 강조 */
  color: #fff;
}
```

> 토큰 변수명은 `apps/web/src/app/globals.css`의 `:root`/`.dark` 정의를 확인해 정확히 맞춘다(예: `--modal`, `--control`, `--muted-foreground`). 정의된 변수명과 다르면 그에 맞춘다.

- [ ] **Step 3: 커밋**

```bash
git add apps/web/package.json pnpm-lock.yaml apps/web/src/features/tutorial/tutorial.css
git commit -m "chore(tutorial): driver.js 추가 + 디자인 토큰 테마 CSS"
```

---

## Task 2: Prisma — User.tutorialSeenAt + 오프라인 마이그레이션

**Files:**
- Modify: `prisma/schema.prisma` (model User, ~L100)
- Create: `prisma/migrations/<timestamp>_add_user_tutorial_seen_at/migration.sql`

> 워크트리엔 .env/DB가 없어 `migrate dev` 불가. `migrate diff`로 SQL을 오프라인 생성한다(참조: reference_offline_prisma_migration). 실제 적용은 배포 시 승인 후. Review Gate(Prisma migrations) — 머지/배포 시 오너 승인 필요.

- [ ] **Step 1: User 모델에 컬럼 추가**

`prisma/schema.prisma`의 `model User { ... }` 안에 추가:
```prisma
  tutorialSeenAt DateTime?
```

- [ ] **Step 2: 마이그레이션 SQL 오프라인 생성**

```bash
cd /Users/simu/Documents/GitHub/campfire
TS=$(date -u +%Y%m%d%H%M%S)
mkdir -p prisma/migrations/${TS}_add_user_tutorial_seen_at
npx prisma migrate diff \
  --from-migrations prisma/migrations \
  --to-schema-datamodel prisma/schema.prisma \
  --script > prisma/migrations/${TS}_add_user_tutorial_seen_at/migration.sql
cat prisma/migrations/${TS}_add_user_tutorial_seen_at/migration.sql
```
Expected: `ALTER TABLE "User" ADD COLUMN "tutorialSeenAt" TIMESTAMP(3);` (테이블/컬럼 실제 매핑명 확인 — `@@map`/`@map`이 있으면 그 이름).

- [ ] **Step 3: prisma client 생성 확인(타입)**

```bash
npx prisma generate
```
Expected: 성공. `tutorialSeenAt` 타입이 client에 반영.

- [ ] **Step 4: 커밋**

```bash
git add prisma/schema.prisma prisma/migrations
git commit -m "feat(tutorial): User.tutorialSeenAt 컬럼 + 마이그레이션(오프라인 생성)"
```

---

## Task 3: API — GET/PATCH /api/v1/me/tutorial

**Files:**
- Create: `apps/web/src/app/api/v1/me/tutorial/route.ts`
- Test: `apps/web/src/app/api/v1/me/tutorial/__tests__/route.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

`apps/web/src/app/api/v1/me/tutorial/__tests__/route.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: { user: { findUnique: vi.fn(), update: vi.fn() } },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { GET, PATCH } from '../route';

beforeEach(() => {
  vi.resetAllMocks();
  mockAuth.mockResolvedValue({ user: { id: 'u-1' } });
});

describe('GET /api/v1/me/tutorial', () => {
  it('미인증 401', async () => {
    mockAuth.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(401);
  });
  it('seen=false (tutorialSeenAt null)', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ tutorialSeenAt: null });
    const res = await GET();
    expect(res.status).toBe(200);
    expect((await res.json()).data.seen).toBe(false);
  });
  it('seen=true (tutorialSeenAt 존재)', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ tutorialSeenAt: new Date() });
    const res = await GET();
    expect((await res.json()).data.seen).toBe(true);
  });
});

describe('PATCH /api/v1/me/tutorial', () => {
  it('미인증 401', async () => {
    mockAuth.mockResolvedValue(null);
    const res = await PATCH();
    expect(res.status).toBe(401);
  });
  it('이미 봤으면 update 안 함(멱등)', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ tutorialSeenAt: new Date('2026-01-01') });
    const res = await PATCH();
    expect(res.status).toBe(200);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });
  it('처음이면 now로 세팅', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ tutorialSeenAt: null });
    mockPrisma.user.update.mockResolvedValue({});
    const res = await PATCH();
    expect(res.status).toBe(200);
    expect(mockPrisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u-1' } }),
    );
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

```bash
cd apps/web && npx vitest run "src/app/api/v1/me/tutorial"
```
Expected: FAIL — `../route` 없음.

- [ ] **Step 3: 라우트 구현**

`apps/web/src/app/api/v1/me/tutorial/route.ts`:
```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

// 튜토리얼 "봤음" 플래그 — 첫 로그인 자동시작 1회 판정 + 재생 버튼은 무관.
export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const u = await prisma.user.findUnique({ where: { id: session.user.id }, select: { tutorialSeenAt: true } });
  return NextResponse.json({ data: { seen: u?.tutorialSeenAt != null } });
});

// 멱등 — 이미 값이 있으면 no-op.
export const PATCH = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const u = await prisma.user.findUnique({ where: { id: session.user.id }, select: { tutorialSeenAt: true } });
  if (u && u.tutorialSeenAt == null) {
    await prisma.user.update({ where: { id: session.user.id }, data: { tutorialSeenAt: new Date() } });
  }
  return NextResponse.json({ data: { ok: true } });
});
```

- [ ] **Step 4: 테스트 통과 확인**

```bash
npx vitest run "src/app/api/v1/me/tutorial"
```
Expected: PASS (7 tests).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/app/api/v1/me/tutorial
git commit -m "feat(tutorial): GET/PATCH /api/v1/me/tutorial (봤음 플래그, 멱등)"
```

---

## Task 4: 스텝 정의 (steps.ts)

**Files:**
- Create: `apps/web/src/features/tutorial/steps.ts`
- Test: `apps/web/src/features/tutorial/__tests__/steps.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

`apps/web/src/features/tutorial/__tests__/steps.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { buildTutorialSteps } from '../steps';

describe('buildTutorialSteps', () => {
  it('5개 스텝 + selector 형식', () => {
    const steps = buildTutorialSteps({ isModerator: false });
    expect(steps).toHaveLength(5);
    expect(steps.map((s) => s.element)).toEqual([
      '[data-tour="channel-sidebar"]',
      '[data-tour="lecture-entry"]',
      '#chat-input-form',
      '#chat-input-form',
      '[data-tour="activity-button"]',
    ]);
  });
  it('강의 스텝 문구가 역할에 따라 다름', () => {
    const student = buildTutorialSteps({ isModerator: false })[1].popover.description;
    const mod = buildTutorialSteps({ isModerator: true })[1].popover.description;
    expect(student).toContain('입장');
    expect(mod).toContain('열고');
    expect(student).not.toEqual(mod);
  });
  it('멘션 스텝은 @ 단일 안내(@@ 아님)', () => {
    const mention = buildTutorialSteps({ isModerator: false })[3].popover.description;
    expect(mention).toContain('@');
    expect(mention).not.toContain('@@');
  });
});
```

- [ ] **Step 2: 실패 확인**

```bash
npx vitest run "src/features/tutorial/__tests__/steps"
```
Expected: FAIL — `../steps` 없음.

- [ ] **Step 3: 구현**

`apps/web/src/features/tutorial/steps.ts`:
```ts
import type { DriveStep } from 'driver.js';

export interface TutorialContext {
  /** 강사/보조강사/매니저/ADMIN 등 강의 모더레이터 권한 */
  isModerator: boolean;
}

/** 캠프파이어 핵심 동선 5스텝. selector는 data-tour 또는 기존 id. 순수 함수. */
export function buildTutorialSteps(ctx: TutorialContext): DriveStep[] {
  return [
    {
      element: '[data-tour="channel-sidebar"]',
      popover: {
        title: '채널 둘러보기',
        description: '주제별 채널을 오가며 대화해요. 공지·질문 등 채널이 카테고리로 나뉘어 있어요.',
        side: 'right',
        align: 'start',
      },
    },
    {
      element: '[data-tour="lecture-entry"]',
      popover: {
        title: '강의 입장',
        description: ctx.isModerator
          ? '여기서 강의를 열고 입장해요. 강의가 닫혀 있으면 "열기"로 표시돼요.'
          : '강의는 여기서 입장해요. 강의가 열리면 LIVE로 표시돼요.',
        side: 'right',
        align: 'start',
      },
    },
    {
      element: '#chat-input-form',
      popover: {
        title: '메시지 보내기',
        description: '메시지를 입력하고 Enter로 보내요(줄바꿈은 Shift+Enter). 파일·이모지·투표도 추가할 수 있어요.',
        side: 'top',
        align: 'center',
      },
    },
    {
      element: '#chat-input-form',
      popover: {
        title: '멘션',
        description: '`@`를 입력하면 사람·그룹·전체(@all)를 한 곳에서 멘션할 수 있어요. `#`은 채널을 멘션해요.',
        side: 'top',
        align: 'center',
      },
    },
    {
      element: '[data-tour="activity-button"]',
      popover: {
        title: '내 활동',
        description: "나를 향한 멘션·스레드·DM은 여기 '내 활동'에 모여요.",
        side: 'bottom',
        align: 'end',
      },
    },
  ];
}
```

- [ ] **Step 4: 통과 확인**

```bash
npx vitest run "src/features/tutorial/__tests__/steps"
```
Expected: PASS.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/tutorial/steps.ts apps/web/src/features/tutorial/__tests__/steps.test.ts
git commit -m "feat(tutorial): 5스텝 정의(steps.ts, 역할 조건부·@ 단일 멘션)"
```

---

## Task 5: useTutorial 훅 (자동시작·구동·필터·저장)

**Files:**
- Create: `apps/web/src/features/tutorial/useTutorial.ts`
- Test: `apps/web/src/features/tutorial/__tests__/useTutorial.test.ts`

핵심 로직(순수 부분을 분리해 테스트 가능하게):
- `filterPresentSteps(steps)` — DOM에 selector가 존재하는 스텝만 남김(빈 스포트라이트 방지).
- `shouldAutoStart({ seen, isDesktop, alreadyStartedThisSession })` — 자동시작 판정.

- [ ] **Step 1: 실패 테스트 작성 (순수 헬퍼)**

`apps/web/src/features/tutorial/__tests__/useTutorial.test.ts`:
```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { shouldAutoStart, filterPresentSteps } from '../useTutorial';

describe('shouldAutoStart', () => {
  it('미시청 + 데스크톱 + 세션 첫 실행 → true', () => {
    expect(shouldAutoStart({ seen: false, isDesktop: true, alreadyStarted: false })).toBe(true);
  });
  it('이미 봤으면 false', () => {
    expect(shouldAutoStart({ seen: true, isDesktop: true, alreadyStarted: false })).toBe(false);
  });
  it('모바일이면 false', () => {
    expect(shouldAutoStart({ seen: false, isDesktop: false, alreadyStarted: false })).toBe(false);
  });
  it('세션 내 이미 시작했으면 false', () => {
    expect(shouldAutoStart({ seen: false, isDesktop: true, alreadyStarted: true })).toBe(false);
  });
});

describe('filterPresentSteps', () => {
  beforeEach(() => { document.body.innerHTML = ''; });
  it('DOM에 있는 selector만 남김', () => {
    document.body.innerHTML = '<div data-tour="channel-sidebar"></div><form id="chat-input-form"></form>';
    const steps = [
      { element: '[data-tour="channel-sidebar"]', popover: { title: 'a', description: 'a' } },
      { element: '[data-tour="lecture-entry"]', popover: { title: 'b', description: 'b' } },
      { element: '#chat-input-form', popover: { title: 'c', description: 'c' } },
    ];
    const out = filterPresentSteps(steps);
    expect(out.map((s) => s.element)).toEqual(['[data-tour="channel-sidebar"]', '#chat-input-form']);
  });
});
```

- [ ] **Step 2: 실패 확인**

```bash
npx vitest run "src/features/tutorial/__tests__/useTutorial"
```
Expected: FAIL — exports 없음.

- [ ] **Step 3: 구현**

`apps/web/src/features/tutorial/useTutorial.ts`:
```ts
'use client';

import { useCallback, useEffect, useRef } from 'react';
import { driver, type DriveStep } from 'driver.js';
import 'driver.js/dist/driver.css';
import './tutorial.css';
import { useIsDesktop } from '@/lib/use-media-query';
import { buildTutorialSteps } from './steps';

export function shouldAutoStart(a: { seen: boolean; isDesktop: boolean; alreadyStarted: boolean }): boolean {
  return !a.seen && a.isDesktop && !a.alreadyStarted;
}

/** selector가 현재 DOM에 존재하는 스텝만 남긴다(빈 스포트라이트 방지). */
export function filterPresentSteps(steps: DriveStep[]): DriveStep[] {
  return steps.filter((s) => typeof s.element === 'string' && document.querySelector(s.element));
}

function runTour(steps: DriveStep[], onDone: () => void): void {
  const present = filterPresentSteps(steps);
  if (present.length === 0) return;
  const d = driver({
    showProgress: true,
    popoverClass: 'campfire-tour',
    nextBtnText: '다음',
    prevBtnText: '이전',
    doneBtnText: '완료',
    overlayColor: 'rgba(0,0,0,0.65)',
    steps: present,
    onDestroyed: onDone,
  });
  d.drive();
}

/**
 * 튜토리얼 오케스트레이션. AppShell에서 1회 마운트.
 * - 자동시작: 미시청 + 데스크톱(md+) + 세션 첫 실행 + 메인 채팅 뷰 렌더 후.
 * - 완료/스킵 시 PATCH /me/tutorial (멱등, fire-and-forget).
 * - 반환 startTutorial(): 설정의 "다시 보기" 버튼용(플래그 변경 없음).
 */
export function useTutorial(opts: { isModerator: boolean }): { startTutorial: () => void } {
  const isDesktop = useIsDesktop();
  const startedRef = useRef(false);

  const markSeen = useCallback(() => {
    void fetch('/api/v1/me/tutorial', { method: 'PATCH' }).catch((e) => console.error('[tutorial] mark seen failed', e));
  }, []);

  const startTutorial = useCallback(() => {
    runTour(buildTutorialSteps({ isModerator: opts.isModerator }), markSeen);
  }, [opts.isModerator, markSeen]);

  useEffect(() => {
    let cancelled = false;
    async function maybeAuto() {
      if (startedRef.current) return;
      let seen = true;
      try {
        const r = await fetch('/api/v1/me/tutorial').then((res) => res.json());
        seen = !!r?.data?.seen;
      } catch {
        seen = true; // 조회 실패 시 자동시작 보류(중복/오작동 방지)
      }
      if (cancelled) return;
      if (!shouldAutoStart({ seen, isDesktop, alreadyStarted: startedRef.current })) return;
      startedRef.current = true;
      // 채널/사이드바 렌더 완료 보장용 1프레임 지연 + 타깃 존재 시에만 구동.
      requestAnimationFrame(() => {
        if (cancelled) return;
        runTour(buildTutorialSteps({ isModerator: opts.isModerator }), markSeen);
      });
    }
    void maybeAuto();
    return () => { cancelled = true; };
  }, [isDesktop, opts.isModerator, markSeen]);

  return { startTutorial };
}
```

- [ ] **Step 4: 통과 확인**

```bash
npx vitest run "src/features/tutorial/__tests__/useTutorial"
```
Expected: PASS.

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/features/tutorial/useTutorial.ts apps/web/src/features/tutorial/__tests__/useTutorial.test.ts
git commit -m "feat(tutorial): useTutorial 훅(자동시작 판정·타깃필터·구동·멱등저장)"
```

---

## Task 6: data-tour 앵커 부착 + AppShell 마운트

**Files:**
- Modify: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx` (~L297 스크롤 div)
- Modify: `apps/web/src/components/layout/sidebars/LectureEntry.tsx` (~L19 진입 button)
- Modify: `apps/web/src/features/chat/components/ChatPanel.tsx` (~L703 내 활동 button)
- Modify: `apps/web/src/components/layout/AppShell.tsx` (useTutorial 마운트)

> ChatInput 폼은 `id="chat-input-form"`이 이미 있어 수정 불필요.

- [ ] **Step 1: ChatSidebar 스크롤 영역에 data-tour 추가**

`ChatSidebar.tsx`의 채널 목록 스크롤 컨테이너(`<div ref={scrollRef} className="h-full overflow-y-auto">`)에 `data-tour="channel-sidebar"` 속성 추가.

- [ ] **Step 2: LectureEntry 진입 버튼에 data-tour 추가**

`LectureEntry.tsx`의 최상위 진입 `<button ... aria-label={...}>`에 `data-tour="lecture-entry"` 추가.

- [ ] **Step 3: ChatPanel "내 활동" 버튼에 data-tour 추가**

`ChatPanel.tsx` ~L703의 데스크톱 헤더 "내 활동" 버튼(`aria-label="내 활동"`)에 `data-tour="activity-button"` 추가. (모바일 버튼 ~L765는 v1 비대상이라 미부착)

- [ ] **Step 4: AppShell에서 useTutorial 마운트**

`AppShell.tsx`에서 현재 user role을 알 수 있는 위치(이미 `currentUserStatus`/role 관련 상태 사용 중)에서:
```tsx
import { useTutorial } from '@/features/tutorial/useTutorial';
import { isLectureModerator } from '@campfire/shared';
// ...
// userRole 소스는 AppShell이 이미 보유한 값을 사용(예: session/init에서 받은 role).
const isModerator = userRole === 'ADMIN' || isLectureModerator(userRole);
useTutorial({ isModerator });
```
> `userRole` 변수가 AppShell에 없으면, AppShell이 role을 받는 경로(서버 세션 prop 또는 init)를 확인해 전달한다. 없으면 보수적으로 `isModerator=false`로 시작(문구만 일반형).

- [ ] **Step 5: typecheck + lint + 빌드 스모크**

```bash
cd /Users/simu/Documents/GitHub/campfire/.claude/worktrees/focusfix
pnpm --filter @campfire/web typecheck
cd apps/web && npx eslint src/features/tutorial src/components/layout/sidebars/ChatSidebar.tsx src/components/layout/sidebars/LectureEntry.tsx src/features/chat/components/ChatPanel.tsx src/components/layout/AppShell.tsx
```
Expected: 둘 다 통과.

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src
git commit -m "feat(tutorial): data-tour 앵커 부착 + AppShell useTutorial 마운트"
```

---

## Task 7: 재생 버튼 (ProfileSettingsModal)

**Files:**
- Modify: `apps/web/src/components/ui/ProfileSettingsModal.tsx`

- [ ] **Step 1: "튜토리얼 다시 보기" 항목 추가**

ProfileSettingsModal의 적절한 섹션(예: 일반/도움말)에 버튼 추가. 클릭 시 모달을 닫고 `startTutorial()` 호출. `startTutorial`은 AppShell의 `useTutorial`에서 내려주거나, 모달이 자체적으로 `useTutorial({ isModerator })`를 호출해 `startTutorial`을 얻는다(훅은 부수효과 없이 startTutorial만 쓰면 자동시작은 fetch로 seen 확인 후 보류되므로 안전 — 단 중복 자동시작 방지 위해 **모달에서는 startTutorial만 쓰고 자동시작 effect가 두 번 돌지 않도록** AppShell 단일 마운트를 유지하고 모달엔 콜백 prop으로 전달하는 방식을 권장).

권장: AppShell에서 `const { startTutorial } = useTutorial({ isModerator })`를 호출하고, ProfileSettingsModal에 `onReplayTutorial={startTutorial}` prop으로 전달. 모달 버튼:
```tsx
<button
  type="button"
  onClick={() => { onClose(); onReplayTutorial?.(); }}
  className="..."
>
  튜토리얼 다시 보기
</button>
```

- [ ] **Step 2: typecheck + lint**

```bash
cd /Users/simu/Documents/GitHub/campfire/.claude/worktrees/focusfix && pnpm --filter @campfire/web typecheck
cd apps/web && npx eslint src/components/ui/ProfileSettingsModal.tsx src/components/layout/AppShell.tsx
```
Expected: 통과.

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src
git commit -m "feat(tutorial): 설정 모달에 '튜토리얼 다시 보기' 추가"
```

---

## Task 8: 전체 검증

- [ ] **Step 1: 단위테스트 전체(튜토리얼 관련)**

```bash
cd apps/web && npx vitest run src/features/tutorial "src/app/api/v1/me/tutorial"
```
Expected: 모두 PASS.

- [ ] **Step 2: typecheck + lint 최종**

```bash
cd /Users/simu/Documents/GitHub/campfire/.claude/worktrees/focusfix && pnpm --filter @campfire/web typecheck && cd apps/web && npx eslint src/features/tutorial
```
Expected: 통과.

- [ ] **Step 3: prod 런타임 QA 체크리스트 (배포 후, 마이그레이션 적용 후)**

- 새 계정/플래그 null 상태에서 첫 진입 시 자동 1회 시작, 5스텝 진행/스킵 동작
- 완료/스킵 후 새로고침 시 재자동시작 안 함(PATCH 반영)
- 설정 "튜토리얼 다시 보기" 동작(플래그와 무관하게 재생)
- 다크/라이트 테마에서 팝오버·dim 톤 정상(다크 무회귀)
- 강의 스텝 문구가 학생/모더레이터에 따라 다름
- 모바일(md 미만)에서 자동시작 안 함
- 타깃 없는 화면(예: 강의 입장 버튼 미표시 클래스)에서 해당 스텝 건너뜀, 빈 스포트라이트 없음

---

## Self-Review (작성자 체크)

- **스펙 커버리지**: 5스텝(Task4)·자동시작+재생(Task5,7)·서버플래그(Task2,3)·전역할공통+강의조건부(Task4)·데스크톱우선(Task5 shouldAutoStart)·driver.js(Task1) — 전부 매핑됨.
- **Review Gate**: Prisma 마이그레이션(Task2)은 머지/배포 시 승인 필요 — 명시함.
- **타입 일관성**: `buildTutorialSteps`→`DriveStep[]`, `useTutorial({isModerator})`→`{startTutorial}`, API `{data:{seen}}`/`{data:{ok}}` 일관.
- **미해결 가정**: AppShell의 `userRole` 변수 가용성(Task6 Step4) — 실제 코드 확인 후 전달 경로 확정. globals.css 토큰 변수명(Task1 Step2) — 실제 정의에 맞춤.
