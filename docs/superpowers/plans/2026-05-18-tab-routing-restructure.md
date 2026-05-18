# Tab Routing Restructure — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 기획서 v1.1(`docs/tabs-spec.md`)의 8탭 골격(채팅·라운지·강의 + 출석·퀴즈·실습·TIL·CA 스텁)을 URL 기반으로 도입하고, 사이드바를 공통 Shell + 탭별 LNB로 분할한다. LiveKit·카메라·라운지 세션은 탭/클래스 전환에 모두 살아 있어야 한다 (PR 261 always-on-camera 정책과 정합).

**Architecture:**
- 현재 `(chat)` 라우트 그룹을 **`(app)`로 개명**, AppShell을 그 layout에서 1회 마운트 → `[classId]` 위쪽에 위치하므로 classId 변경에도 unmount 안됨
- 모든 새 URL은 `app/(app)/c/[classId]/...` 하위 — page.tsx는 빈 컴포넌트, AppShell이 `usePathname`/`useParams`로 라우트 해석 (현재 패턴 유지)
- AppShell의 `activeTab` state를 pathname 파생으로 전환. 8탭 분기 추가. 5개 스텁 탭은 conditional 렌더 (다른 탭 영속 위해 `h-0` 패턴 유지)
- DM은 `/c/[classId]/dm/[channelId]` 안쪽으로 이동, glob entry `/dm/[channelId]`는 `lastActiveClassId` 쿠키 → redirect
- Legacy `/channels/[classId]/[channelId]` → 308 redirect
- Sidebar 860줄을 `SidebarShell` + `ChatSidebar`(기존 채널/DM) + 7개 스텁 사이드바 + `ClassDropdown` + `ProfileFooter`로 분할
- 클래스 설정 트리거는 ClassDropdown 메뉴 안 "⚙ 클래스 설정" 항목으로 이동

**Tech Stack:** Next.js 14 App Router, TypeScript strict, Tailwind, vitest, Playwright, lucide-react.

**Spec:** `docs/tabs-spec.md` (v1.1, 2026-05-18)

**확정된 정책 (사용자 결정 2026-05-18):**
| 항목 | 결정 |
|---|---|
| URL 스키마 | `/c/[classId]/{chat|chat/[channelId]|dm/[channelId]|lounge|video|attendance|quiz|lab|til|ca}` |
| 영속 layout | `(app)/layout.tsx` (= 현재 `(chat)/layout.tsx`와 동등 위치) |
| 디폴트 탭 | chat — `/c/[classId]` 진입 시 chat 디폴트 채널로 |
| Legacy 호환 | `/channels/[classId]/[channelId]` → `/c/[classId]/chat/[channelId]` 308 redirect |
| DM 글로벌 진입 | `/dm/[channelId]` → 쿠키 `lastActiveClassId` 읽어 `/c/[lastActive]/dm/[channelId]` redirect. 쿠키 없으면 첫 enrollment 클래스 |
| 사이드바 | `SidebarShell`(ClassDropdown + slot + ProfileFooter) + 탭별 LNB 8종 |
| 클래스 설정 진입 | ClassDropdown 메뉴 마지막 "⚙ 클래스 설정" |
| Admin 토글 | **미노출** |
| 스텁 5탭 LNB | spec §3·4·6·7·8 메뉴 라벨만 더미 (클릭 no-op + "준비 중" 툴팁) |
| 스텁 5탭 메인 | spec 메뉴 헤더 + "준비 중" 카드 |
| 모바일 탭바 | 가로 스크롤 + 활성 탭 자동 중앙 정렬 (8탭 모두 노출) |
| Admin 영역 | **이번 작업에서 제외** |
| 디자인 시스템 | **이번 작업에서 제외** (Drawer/Calendar/Chart 등 미도입) |

**Scope (이 plan):**
- (chat) → (app) 라우트 그룹 개명 및 AppShell 위치 이전
- /c/[classId]/... 라우트 트리 신설 (12개 page.tsx)
- AppShell의 activeTab을 URL 파생으로 전환 + 5개 스텁 분기
- TabBar 8탭 확장 + 모바일 가로 스크롤
- legacy 308 redirect + DM 쿠키 redirect
- Sidebar 분할: SidebarShell + ClassDropdown + ProfileFooter + ChatSidebar + 7개 스텁 사이드바
- ClassSettingsModal 트리거를 ClassDropdown으로 이전
- 5개 스텁 메인 컴포넌트

**Out of scope (별도 plan):**
- 5개 스텁 탭의 실제 기능 구현 (출석 QR, 퀴즈, 실습 에디터, TIL 폼, CA 게시판)
- PIP 통합 (spec §11) — PR 261 카메라 작업과 별도
- Admin 영역 12개 메뉴
- 디자인 시스템(Drawer/Calendar/Chart/Editor)
- 라운지/강의 탭의 spec LNB 실제 동작 (메인 광장/작업 공간, 자료실, QnA Drawer 등) — 라벨만 더미
- TabBar 모바일 풀폭 디자인 토큰 정비

---

## File Structure

### 신규 생성
```
apps/web/src/app/(app)/                              # (chat)에서 개명
  ├─ layout.tsx                                       # (chat)/layout.tsx 그대로 이전
  ├─ error.tsx                                        # (chat)/error.tsx 그대로 이전
  └─ c/[classId]/
      ├─ page.tsx                                     # → redirect /c/[classId]/chat
      ├─ chat/
      │   ├─ page.tsx                                 # 디폴트 채널 redirect
      │   └─ [channelId]/page.tsx                     # AppShell 마운트용 빈 페이지
      ├─ dm/[channelId]/page.tsx                      # AppShell 마운트용 빈 페이지
      ├─ lounge/page.tsx                              # 빈 페이지
      ├─ video/page.tsx                               # 빈 페이지
      ├─ attendance/page.tsx                          # 빈 페이지 (stub 탭)
      ├─ quiz/page.tsx                                # 빈 페이지 (stub 탭)
      ├─ lab/page.tsx                                 # 빈 페이지 (stub 탭)
      ├─ til/page.tsx                                 # 빈 페이지 (stub 탭)
      └─ ca/page.tsx                                  # 빈 페이지 (stub 탭)
apps/web/src/app/
  ├─ channels/[classId]/[channelId]/page.tsx          # legacy 308 redirect
  └─ dm/[channelId]/page.tsx                          # 쿠키 기반 redirect
apps/web/src/components/layout/
  ├─ SidebarShell.tsx                                 # 공통 shell (top/middle/bottom)
  ├─ ClassDropdown.tsx                                # 상단 클래스 선택 드롭다운 + 설정
  ├─ ProfileFooter.tsx                                # 하단 프로필 영역
  ├─ sidebars/ChatSidebar.tsx                         # 기존 Sidebar.tsx의 채널/DM 영역
  ├─ sidebars/LoungeSidebar.tsx                       # spec LNB 더미
  ├─ sidebars/VideoSidebar.tsx                        # spec LNB 더미
  ├─ sidebars/AttendanceSidebar.tsx                   # spec LNB 더미
  ├─ sidebars/QuizSidebar.tsx                         # spec LNB 더미
  ├─ sidebars/LabSidebar.tsx                          # spec LNB 더미
  ├─ sidebars/TilSidebar.tsx                          # spec LNB 더미
  ├─ sidebars/CaSidebar.tsx                           # spec LNB 더미
  └─ stubs/                                            # 5개 스텁 메인
      ├─ AttendanceStub.tsx
      ├─ QuizStub.tsx
      ├─ LabStub.tsx
      ├─ TilStub.tsx
      └─ CaStub.tsx
apps/web/src/lib/
  └─ last-active-class.ts                             # 쿠키 read/write 유틸
apps/web/src/lib/__tests__/
  └─ last-active-class.test.ts
apps/web/src/components/layout/__tests__/
  ├─ ClassDropdown.test.tsx
  ├─ SidebarShell.test.tsx
  └─ tab-from-pathname.test.ts                        # URL → TabId 파생 로직 단위 테스트
```

### 수정
- `apps/web/src/components/layout/AppShell.tsx` (832줄): activeTab을 pathname 파생으로 + 5개 스텁 분기 + ClassSettings 트리거 제거 (이미 Sidebar 안)
- `apps/web/src/components/layout/TabBar.tsx` (53줄): 8탭 확장 + 라우터 push + 모바일 가로 스크롤·중앙 정렬
- `apps/web/src/components/layout/Sidebar.tsx` (860줄): SidebarShell 사용으로 슬림화 (또는 ChatSidebar로 흡수 후 props만 보존)
- `apps/web/src/app/page.tsx` (47줄): redirect 대상을 `/c/[classId]/chat/[channelId]`로 변경

### 삭제
- `apps/web/src/app/(chat)/` 디렉토리 전체 (개명 이후)
- `apps/web/src/app/(chat)/channels/[classId]/[channelId]/page.tsx`, `(chat)/dm/[channelId]/page.tsx` — 새 위치로 이전 후 이전 위치는 자동 삭제

---

## Task 0: Setup branch

**Files:** —

- [ ] **Step 1: 새 feature 브랜치 생성**

```bash
git checkout main
git pull --ff-only
git checkout -b feature/tab-routing-restructure
```

- [ ] **Step 2: PR 261 작업 영역 확인 (충돌 사전 파악)**

```bash
gh pr diff 261 --name-only
```

기대: 카메라 관련 파일 목록. 본 plan에서 건드릴 파일(특히 `AppShell.tsx`)과 겹치면 마이그레이션 전략을 메모. 충돌 큰 경우 PR 261 머지 후 rebase 권장.

- [ ] **Step 3: baseline `pnpm verify` 통과 확인**

```bash
pnpm verify
```

Expected: exit 0 (전체 lint/typecheck/test 통과). 실패 시 작업 시작 전 main 수정.

---

## Task 1: lastActiveClassId 쿠키 유틸

**Files:**
- Create: `apps/web/src/lib/last-active-class.ts`
- Test: `apps/web/src/lib/__tests__/last-active-class.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```typescript
// apps/web/src/lib/__tests__/last-active-class.test.ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readLastActiveClassIdFromCookie, COOKIE_NAME } from '../last-active-class';

describe('last-active-class', () => {
  it('빈 쿠키 → null', () => {
    expect(readLastActiveClassIdFromCookie('')).toBeNull();
  });

  it('다른 쿠키만 있으면 → null', () => {
    expect(readLastActiveClassIdFromCookie('foo=bar; baz=qux')).toBeNull();
  });

  it('쿠키 값 추출', () => {
    expect(readLastActiveClassIdFromCookie(`${COOKIE_NAME}=cls-frontend-7`)).toBe('cls-frontend-7');
  });

  it('다른 쿠키와 혼합', () => {
    expect(readLastActiveClassIdFromCookie(`foo=bar; ${COOKIE_NAME}=cls-x; baz=qux`)).toBe('cls-x');
  });

  it('URL-encoded 값 디코드', () => {
    expect(readLastActiveClassIdFromCookie(`${COOKIE_NAME}=cls%2Db-1`)).toBe('cls-b-1');
  });
});
```

- [ ] **Step 2: 테스트 실행 (실패 확인)**

```bash
pnpm --filter @campfire/web exec vitest run src/lib/__tests__/last-active-class.test.ts
```

Expected: FAIL — 모듈 없음.

- [ ] **Step 3: 유틸 구현**

```typescript
// apps/web/src/lib/last-active-class.ts
export const COOKIE_NAME = 'lastActiveClassId';
export const COOKIE_MAX_AGE_DAYS = 30;

/** 서버에서 cookie 헤더 raw string을 받아 lastActiveClassId 추출. 없으면 null. */
export function readLastActiveClassIdFromCookie(cookieHeader: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';').map((p) => p.trim());
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const name = part.slice(0, eq);
    if (name === COOKIE_NAME) {
      try {
        return decodeURIComponent(part.slice(eq + 1));
      } catch {
        return part.slice(eq + 1);
      }
    }
  }
  return null;
}

/** 클라이언트에서 document.cookie에 lastActiveClassId 기록. 30일 만료. */
export function writeLastActiveClassIdToCookie(classId: string): void {
  if (typeof document === 'undefined') return;
  const maxAge = COOKIE_MAX_AGE_DAYS * 24 * 60 * 60;
  document.cookie = `${COOKIE_NAME}=${encodeURIComponent(classId)}; Path=/; Max-Age=${maxAge}; SameSite=Lax`;
}
```

- [ ] **Step 4: 테스트 통과 확인**

```bash
pnpm --filter @campfire/web exec vitest run src/lib/__tests__/last-active-class.test.ts
```

Expected: PASS (5 tests).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/lib/last-active-class.ts apps/web/src/lib/__tests__/last-active-class.test.ts
git commit -m "feat(layout): lastActiveClassId 쿠키 유틸 — DM 글로벌 redirect 기반"
```

---

## Task 2: (chat) → (app) 라우트 그룹 개명 (구조 이전)

> 이 단계는 **behavior change 0**. 디렉토리 이름만 변경. 모든 기존 URL 그대로 작동.

**Files:**
- Move: `apps/web/src/app/(chat)/` → `apps/web/src/app/(app)/`

- [ ] **Step 1: 디렉토리 git mv**

```bash
git mv "apps/web/src/app/(chat)" "apps/web/src/app/(app)"
```

- [ ] **Step 2: 내부 참조 없음 확인**

```bash
grep -rn "\(chat\)" apps/web/src 2>/dev/null
```

Expected: 0 hits (route group 이름은 코드에서 import 경로에 등장하지 않음 — Next.js convention).

- [ ] **Step 3: dev 서버 재기동 및 스모크**

dev 서버를 재시작하고(`pnpm dev`), 브라우저로 `/channels/cls-frontend-7/ch-general`이 정상 표시되는지 확인. 이 시점에 URL 스키마는 그대로.

- [ ] **Step 4: typecheck & test**

```bash
pnpm typecheck && pnpm test
```

Expected: exit 0.

- [ ] **Step 5: 커밋**

```bash
git commit -m "refactor(app): (chat) 라우트 그룹 → (app)으로 개명 — 새 탭 도입 준비"
```

---

## Task 3: 신규 `/c/[classId]/...` 라우트 트리 — 빈 page 파일

> 이 단계도 **behavior change 0**. 새 URL 진입 시 AppShell은 마운트되지만 `selectedClassId`만 URL에서 잡고 chat 디폴트 동작.

**Files:**
- Create: `apps/web/src/app/(app)/c/[classId]/page.tsx`
- Create: `apps/web/src/app/(app)/c/[classId]/chat/page.tsx`
- Create: `apps/web/src/app/(app)/c/[classId]/chat/[channelId]/page.tsx`
- Create: `apps/web/src/app/(app)/c/[classId]/dm/[channelId]/page.tsx`
- Create: `apps/web/src/app/(app)/c/[classId]/lounge/page.tsx`
- Create: `apps/web/src/app/(app)/c/[classId]/video/page.tsx`
- Create: `apps/web/src/app/(app)/c/[classId]/attendance/page.tsx`
- Create: `apps/web/src/app/(app)/c/[classId]/quiz/page.tsx`
- Create: `apps/web/src/app/(app)/c/[classId]/lab/page.tsx`
- Create: `apps/web/src/app/(app)/c/[classId]/til/page.tsx`
- Create: `apps/web/src/app/(app)/c/[classId]/ca/page.tsx`

- [ ] **Step 1: 빈 page 템플릿 9개 생성**

각 파일의 내용은 동일:

```tsx
// URL 매칭용 빈 페이지 — AppShell이 usePathname/useParams로 라우트 파라미터를 직접 읽음
export default function Page() {
  return null;
}
```

생성 대상 (chat/[channelId], dm/[channelId], lounge, video, attendance, quiz, lab, til, ca).

- [ ] **Step 2: chat 디폴트 채널 redirect 페이지**

`apps/web/src/app/(app)/c/[classId]/chat/page.tsx`:

```tsx
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export default async function ChatIndexPage({ params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect('/login');

  const firstChannel = await prisma.channel.findFirst({
    where: { classId, type: { not: 'DM' } },
    orderBy: { position: 'asc' },
    select: { id: true },
  });

  if (firstChannel) {
    redirect(`/c/${classId}/chat/${firstChannel.id}`);
  } else {
    redirect(`/c/${classId}/chat/_`);
  }
}
```

- [ ] **Step 3: 클래스 루트 redirect 페이지**

`apps/web/src/app/(app)/c/[classId]/page.tsx`:

```tsx
import { redirect } from 'next/navigation';

export default async function ClassRootPage({ params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  redirect(`/c/${classId}/chat`);
}
```

- [ ] **Step 4: 브라우저로 새 URL 진입 스모크**

dev 서버에서 `/c/cls-frontend-7`, `/c/cls-frontend-7/chat`, `/c/cls-frontend-7/lounge` 등을 직접 입력. 모두 AppShell이 마운트되고 chat 탭이 보여야 함(아직 tab 분기 미적용 상태이므로 lounge 등도 chat이 보이는 것이 정상).

- [ ] **Step 5: typecheck**

```bash
pnpm typecheck
```

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/app/\(app\)/c/
git commit -m "feat(routing): /c/[classId]/[tab] 라우트 트리 — 빈 page (AppShell 마운트용)"
```

---

## Task 4: TabBar 8탭 확장 + URL 기반 + 모바일 가로 스크롤

**Files:**
- Modify: `apps/web/src/components/layout/TabBar.tsx`

- [ ] **Step 1: TabBar 재작성**

```tsx
// apps/web/src/components/layout/TabBar.tsx
'use client';

import { useEffect, useRef } from 'react';
import {
  MessageSquare, Map, Camera, FileText, Video,
  Wrench, Flame, Mountain,
} from 'lucide-react';

export const TAB_IDS = [
  'chat', 'lounge', 'attendance', 'quiz', 'video', 'lab', 'til', 'ca',
] as const;
export type TabId = typeof TAB_IDS[number];

interface TabBarProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  variant?: 'inline' | 'bottom-bar';
}

const TABS = [
  { id: 'chat' as const, label: '채팅', icon: MessageSquare },
  { id: 'lounge' as const, label: '라운지', icon: Map },
  { id: 'attendance' as const, label: '출석', icon: Camera },
  { id: 'quiz' as const, label: '퀴즈', icon: FileText },
  { id: 'video' as const, label: '강의', icon: Video },
  { id: 'lab' as const, label: '실습', icon: Wrench },
  { id: 'til' as const, label: 'TIL', icon: Flame },
  { id: 'ca' as const, label: 'CA', icon: Mountain },
] as const;

export function TabBar({ activeTab, onTabChange, variant = 'inline' }: TabBarProps) {
  const isBottomBar = variant === 'bottom-bar';
  const containerRef = useRef<HTMLDivElement | null>(null);
  const activeRef = useRef<HTMLButtonElement | null>(null);

  // 모바일 가로 스크롤: 활성 탭이 보이지 않으면 자동 중앙 정렬
  useEffect(() => {
    if (!isBottomBar) return;
    const el = activeRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [activeTab, isBottomBar]);

  return (
    <nav
      ref={containerRef}
      role="tablist"
      aria-label="콘텐츠 탭"
      className={
        `flex h-12 border-b border-[#202225] bg-[#2c2e35] ` +
        (isBottomBar ? 'overflow-x-auto scrollbar-none snap-x' : '')
      }
    >
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            ref={isActive ? activeRef : null}
            role="tab"
            aria-selected={isActive}
            onClick={() => onTabChange(tab.id)}
            className={
              `flex h-full shrink-0 items-center gap-1.5 px-4 text-sm font-medium transition-colors ` +
              (isBottomBar ? 'snap-center min-w-[88px] justify-center' : '') + ' ' +
              (isActive
                ? 'border-b-2 border-white text-white bg-white/5'
                : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/[0.02]')
            }
          >
            <Icon size={16} />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
```

주의:
- `TAB_IDS` const tuple 추가 — 다른 파일에서 import해서 pathname → tab 파생 시 사용
- `scrollbar-none` Tailwind 클래스가 없다면 globals.css에 `.scrollbar-none::-webkit-scrollbar { display: none }` 추가 필요 (별도 step 3에서)
- 기존에는 8탭 모두 데스크톱 inline에서 단순 horizontal flex로 fit. 폭이 부족할 경우 작은 화면에서도 overflow scroll 동작

- [ ] **Step 2: TabBar import 사용처 확인**

```bash
grep -rn "from '@/components/layout/TabBar'" apps/web/src 2>/dev/null
```

기대: `AppShell.tsx` 1곳. `TabId` import는 `TAB_IDS` 추가 후에도 호환.

- [ ] **Step 3: globals.css에 scrollbar-none 유틸 추가 (없으면)**

```bash
grep -n "scrollbar-none" apps/web/src/app/globals.css 2>/dev/null
```

없으면 globals.css 끝에 추가:

```css
.scrollbar-none { scrollbar-width: none; }
.scrollbar-none::-webkit-scrollbar { display: none; }
```

- [ ] **Step 4: typecheck + 기존 동작 확인**

```bash
pnpm typecheck
```

dev 서버에서 채팅/강의/라운지 탭 클릭이 여전히 작동(현재 onTabChange는 setState 기반). 새 5탭은 클릭은 되지만 setState만 변경되어 아직 분기 없음 → 빈 화면이 표시됨(다음 task에서 stub 추가).

- [ ] **Step 5: 커밋**

```bash
git add apps/web/src/components/layout/TabBar.tsx apps/web/src/app/globals.css
git commit -m "feat(layout): TabBar 8탭 확장 + 모바일 가로 스크롤·자동 중앙 정렬"
```

---

## Task 5: AppShell의 activeTab을 URL pathname 파생으로 전환

> Task 4에서 TabBar는 8탭이 됐지만 클릭 핸들러는 `setActiveTab`. 이제 클릭 시 `router.push` 하고, `activeTab`은 pathname에서 파생.

**Files:**
- Create: `apps/web/src/components/layout/tab-from-pathname.ts`
- Test: `apps/web/src/components/layout/__tests__/tab-from-pathname.test.ts`
- Modify: `apps/web/src/components/layout/AppShell.tsx`

- [ ] **Step 1: 파생 함수 테스트 작성**

```typescript
// apps/web/src/components/layout/__tests__/tab-from-pathname.test.ts
import { describe, it, expect } from 'vitest';
import { tabFromPathname } from '../tab-from-pathname';

describe('tabFromPathname', () => {
  it('chat 경로', () => {
    expect(tabFromPathname('/c/c1/chat')).toBe('chat');
    expect(tabFromPathname('/c/c1/chat/ch-1')).toBe('chat');
  });

  it('dm은 chat 탭으로 취급', () => {
    expect(tabFromPathname('/c/c1/dm/d1')).toBe('chat');
  });

  it('기타 탭 직접 매핑', () => {
    for (const t of ['lounge', 'video', 'attendance', 'quiz', 'lab', 'til', 'ca']) {
      expect(tabFromPathname(`/c/c1/${t}`)).toBe(t);
    }
  });

  it('legacy /channels 경로 → chat', () => {
    expect(tabFromPathname('/channels/c1/ch-1')).toBe('chat');
  });

  it('legacy /dm 경로 → chat', () => {
    expect(tabFromPathname('/dm/d1')).toBe('chat');
  });

  it('알 수 없는 경로 → chat 디폴트', () => {
    expect(tabFromPathname('/')).toBe('chat');
    expect(tabFromPathname('/c/c1/unknown')).toBe('chat');
  });
});
```

- [ ] **Step 2: 함수 구현**

```typescript
// apps/web/src/components/layout/tab-from-pathname.ts
import { TAB_IDS, type TabId } from './TabBar';

const TAB_ID_SET = new Set<string>(TAB_IDS);

export function tabFromPathname(pathname: string): TabId {
  // /c/[classId]/[tab]...
  const cMatch = pathname.match(/^\/c\/[^/]+\/([^/]+)/);
  if (cMatch) {
    const seg = cMatch[1]!;
    if (seg === 'dm') return 'chat';
    if (TAB_ID_SET.has(seg)) return seg as TabId;
  }
  // legacy: /channels/[classId]/[channelId], /dm/[channelId]
  if (pathname.startsWith('/channels/') || pathname.startsWith('/dm/')) {
    return 'chat';
  }
  return 'chat';
}
```

- [ ] **Step 3: 테스트 실행 (통과)**

```bash
pnpm --filter @campfire/web exec vitest run src/components/layout/__tests__/tab-from-pathname.test.ts
```

Expected: PASS (7 tests).

- [ ] **Step 4: AppShell.tsx — activeTab 파생 + router.push 적용**

`apps/web/src/components/layout/AppShell.tsx` 수정 (line 48 근처):

```typescript
// 기존:
// const [activeTab, setActiveTab] = useState<TabId>('chat');

// 변경:
const activeTab = tabFromPathname(pathname);

// onTabChange 핸들러를 새로 작성 (TabBar에 전달)
const onTabChange = useCallback((tab: TabId) => {
  if (!selectedClassId) return; // 클래스 미선택 시 무시
  if (tab === 'chat') {
    // 디폴트 채널로 이동 (selectedChannel 또는 첫 채널)
    const targetChannel = selectedChannel?.id ?? channels[0]?.id;
    if (targetChannel) {
      router.push(`/c/${selectedClassId}/chat/${targetChannel}`);
    } else {
      router.push(`/c/${selectedClassId}/chat`);
    }
  } else {
    router.push(`/c/${selectedClassId}/${tab}`);
  }
}, [router, selectedClassId, selectedChannel, channels]);
```

`tabFromPathname` import 추가:

```typescript
import { tabFromPathname } from './tab-from-pathname';
```

TabBar 전달 부분(파일 내 grep으로 찾기, 대략 line 700+ TabBar 사용처):

```tsx
<TabBar activeTab={activeTab} onTabChange={onTabChange} />
```

`setActiveTab` 호출이 남아있다면 모두 제거(grep으로 검색).

- [ ] **Step 5: 채널 클릭 시 새 URL 사용**

AppShell.tsx 내 `router.push('/channels/${...}/${channelId}')` 호출들을 `/c/${...}/chat/${channelId}`로 일괄 교체. grep:

```bash
grep -n "router.push.*channels\|router.replace.*channels" apps/web/src/components/layout/AppShell.tsx
```

각 호출을 새 패턴으로 교체. 마찬가지로 DM 진입은 `/c/${classId}/dm/${dmChannelId}` (selectedClassId가 있을 때).

- [ ] **Step 6: lastActiveClassId 쿠키 기록**

AppShell.tsx에서 selectedClassId 변경 시 쿠키에 기록 (DM glob redirect 대비):

```typescript
import { writeLastActiveClassIdToCookie } from '@/lib/last-active-class';

useEffect(() => {
  if (selectedClassId) writeLastActiveClassIdToCookie(selectedClassId);
}, [selectedClassId]);
```

- [ ] **Step 7: dev 서버 스모크**

`/c/cls-frontend-7/chat/ch-general` 접속 → 채팅 정상 표시. 탭바에서 라운지 클릭 → URL이 `/c/cls-frontend-7/lounge`로 변경 + 라운지 패널 표시. 다시 채팅 클릭 → URL이 chat/[channelId]로 복귀.

브라우저 devtools로 `document.cookie`에 `lastActiveClassId=cls-frontend-7` 기록 확인.

- [ ] **Step 8: typecheck + 단위 테스트**

```bash
pnpm typecheck && pnpm --filter @campfire/web test
```

- [ ] **Step 9: 커밋**

```bash
git add apps/web/src/components/layout/AppShell.tsx \
        apps/web/src/components/layout/tab-from-pathname.ts \
        apps/web/src/components/layout/__tests__/tab-from-pathname.test.ts
git commit -m "feat(layout): AppShell activeTab을 URL pathname 파생으로 전환 — TabBar 클릭은 router.push"
```

---

## Task 6: Legacy `/channels` 308 redirect + DM 글로벌 쿠키 redirect

**Files:**
- Modify: `apps/web/src/app/(app)/channels/[classId]/[channelId]/page.tsx`  *(현재 위치 — Task 2 이후)*
- Modify: `apps/web/src/app/(app)/dm/[channelId]/page.tsx`
- Modify: `apps/web/src/app/page.tsx`

> 두 페이지가 `(app)` 그룹 안에 있으면 AppShell이 잠깐 마운트된 뒤 redirect되어 비효율. **route group 밖**으로 옮긴다.

- [ ] **Step 1: legacy `/channels` 페이지를 group 밖으로 이전 + redirect로 교체**

```bash
mkdir -p apps/web/src/app/channels/\[classId\]/\[channelId\]
git mv "apps/web/src/app/(app)/channels" "apps/web/src/app/channels"
```

내용 교체:

```tsx
// apps/web/src/app/channels/[classId]/[channelId]/page.tsx
import { redirect, permanentRedirect } from 'next/navigation';

export default async function LegacyChannelRedirect({
  params,
}: {
  params: Promise<{ classId: string; channelId: string }>;
}) {
  const { classId, channelId } = await params;
  // 308 permanent redirect — SEO/캐시·외부 링크 모두 새 URL로 유도
  permanentRedirect(`/c/${classId}/chat/${channelId}`);
}
```

- [ ] **Step 2: legacy `/dm/[channelId]`를 group 밖으로 + 쿠키 redirect 구현**

```bash
git mv "apps/web/src/app/(app)/dm" "apps/web/src/app/dm"
```

내용 교체:

```tsx
// apps/web/src/app/dm/[channelId]/page.tsx
import { redirect, permanentRedirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { COOKIE_NAME } from '@/lib/last-active-class';

export default async function DmGlobalRedirect({
  params,
}: {
  params: Promise<{ channelId: string }>;
}) {
  const { channelId } = await params;
  const session = await auth();
  if (!session?.user?.id) redirect('/login');

  const cookieStore = await cookies();
  const lastActive = cookieStore.get(COOKIE_NAME)?.value;
  let targetClassId = lastActive;

  if (!targetClassId) {
    const enrollment = await prisma.enrollment.findFirst({
      where: { userId: session.user.id },
      orderBy: { class: { createdAt: 'asc' } },
      select: { classId: true },
    });
    targetClassId = enrollment?.classId;
  }

  if (!targetClassId) redirect('/');
  // 일반 redirect — 308이 아닌 이유: 쿠키 값에 따라 결과가 바뀔 수 있어 캐시되면 안 됨
  redirect(`/c/${targetClassId}/dm/${channelId}`);
}
```

- [ ] **Step 3: 루트 `app/page.tsx`의 redirect 대상 갱신**

`apps/web/src/app/page.tsx` 수정:

```tsx
// 기존: redirect(`/channels/${enrollment.classId}/${firstChannel.id}`);
// 변경:
if (firstChannel) {
  redirect(`/c/${enrollment.classId}/chat/${firstChannel.id}`);
} else {
  redirect(`/c/${enrollment.classId}/chat`);
}
// (`/channels/_/_` 케이스는 사용 안함 — chat redirect 페이지가 빈 상태 처리)
```

`/channels/_/_` redirect는 enrollment 없을 때만 도달했음. 이 경우 처리:

```tsx
if (!enrollment) {
  // 등록된 클래스 없음 — 빈 상태 화면 (별도 라우트 또는 /login 등)
  redirect('/login');  // 또는 보존하려면 '/c/_/chat'
}
```

선택: 단순화를 위해 enrollment 없을 때는 `/login`으로 보낸다(빈 상태 화면은 별도 plan).

- [ ] **Step 4: 스모크 — 3가지 케이스 확인**

dev 서버에서:
1. `/channels/cls-frontend-7/ch-general` → 308 → `/c/cls-frontend-7/chat/ch-general` 정상 표시
2. `/dm/dm-xyz` (실제 DM ID로) → 쿠키에 cls-frontend-7 있는 상태 → `/c/cls-frontend-7/dm/dm-xyz`로 redirect
3. 쿠키 삭제 후 다시 `/dm/dm-xyz` → 첫 enrollment 클래스로 redirect

- [ ] **Step 5: typecheck**

```bash
pnpm typecheck
```

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/app/channels apps/web/src/app/dm apps/web/src/app/page.tsx
git commit -m "feat(routing): legacy /channels 308 redirect + /dm 글로벌 진입 쿠키 기반 redirect"
```

---

## Task 7: 5개 스텁 메인 컴포넌트

**Files:**
- Create: `apps/web/src/components/layout/stubs/AttendanceStub.tsx`
- Create: `apps/web/src/components/layout/stubs/QuizStub.tsx`
- Create: `apps/web/src/components/layout/stubs/LabStub.tsx`
- Create: `apps/web/src/components/layout/stubs/TilStub.tsx`
- Create: `apps/web/src/components/layout/stubs/CaStub.tsx`

- [ ] **Step 1: 공통 stub 컴포넌트 — AttendanceStub**

```tsx
// apps/web/src/components/layout/stubs/AttendanceStub.tsx
export function AttendanceStub() {
  return (
    <div className="flex h-full w-full items-center justify-center bg-[#1e1f22]">
      <div className="max-w-md rounded-xl border border-[#3a3c43] bg-[#2c2e35] px-8 py-10 text-center">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-zinc-500">출석 허브</p>
        <h2 className="mb-3 text-lg font-medium text-white">준비 중</h2>
        <p className="text-sm leading-relaxed text-zinc-400">
          QR 인증·출석 히스토리·조퇴/공결/정정 신청·수강증명서 발급은 추후 단계에서 도입됩니다.
        </p>
      </div>
    </div>
  );
}
```

- [ ] **Step 2: 동일 패턴으로 QuizStub, LabStub, TilStub, CaStub 작성**

각 파일 동일 구조, 다른 문구:
- QuizStub: "오늘 퀴즈·히스토리·내 성장은 추후 단계에서 도입됩니다."
- LabStub: "오늘 실습·분반·도전 모드는 추후 단계에서 도입됩니다."
- TilStub: "TIL 작성·복습용 노트·우수 TIL·공유 게시판은 추후 단계에서 도입됩니다."
- CaStub: "CA 일정 게시판·1on1 신청·참여 히스토리는 추후 단계에서 도입됩니다."

- [ ] **Step 3: AppShell.tsx에 5개 분기 추가**

기존 chat/video/lounge 패널 렌더 영역 근처에 추가 (메인 콘텐츠 영역):

```tsx
{activeTab === 'attendance' && <AttendanceStub />}
{activeTab === 'quiz' && <QuizStub />}
{activeTab === 'lab' && <LabStub />}
{activeTab === 'til' && <TilStub />}
{activeTab === 'ca' && <CaStub />}
```

영속성이 필요한 chat/video/lounge와 달리 스텁은 mount/unmount 무해 — `h-0 overflow-hidden` 트릭 불필요.

import 추가:

```tsx
import { AttendanceStub } from './stubs/AttendanceStub';
import { QuizStub } from './stubs/QuizStub';
import { LabStub } from './stubs/LabStub';
import { TilStub } from './stubs/TilStub';
import { CaStub } from './stubs/CaStub';
```

- [ ] **Step 4: 스모크 — 5개 새 탭이 stub 카드로 보이는지**

dev 서버에서 `/c/cls-frontend-7/attendance`, `/quiz`, `/lab`, `/til`, `/ca` 각각 접속. 각 탭에 "준비 중" 카드 표시.

- [ ] **Step 5: typecheck**

```bash
pnpm typecheck
```

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/components/layout/stubs apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(layout): 5개 신규 탭(출석·퀴즈·실습·TIL·CA) 스텁 메인 도입"
```

---

## Task 8: SidebarShell + ProfileFooter 추출

> Sidebar.tsx 860줄을 한 번에 분할하지 않고, 먼저 **공통 외곽**(SidebarShell + ProfileFooter)을 추출하고 기존 Sidebar 본문은 그대로 둠. 다음 task에서 점진 이전.

**Files:**
- Create: `apps/web/src/components/layout/SidebarShell.tsx`
- Create: `apps/web/src/components/layout/ProfileFooter.tsx`
- Create: `apps/web/src/components/layout/__tests__/SidebarShell.test.tsx`

- [ ] **Step 1: SidebarShell 컴포넌트 + 테스트**

```tsx
// apps/web/src/components/layout/SidebarShell.tsx
import type { ReactNode } from 'react';

interface SidebarShellProps {
  /** 상단(고정): 클래스 드롭다운 등 */
  top: ReactNode;
  /** 중앙(스크롤): 탭별 LNB */
  children: ReactNode;
  /** 하단(고정): 본인 프로필 */
  bottom: ReactNode;
  /** 모바일 sidebar 열림 여부 (off-canvas) */
  isOpen?: boolean;
  /** 모바일에서 닫기 */
  onClose?: () => void;
}

export function SidebarShell({ top, children, bottom, isOpen = true, onClose }: SidebarShellProps) {
  return (
    <>
      {/* 모바일 backdrop */}
      {onClose && isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={onClose}
          aria-hidden
        />
      )}
      <aside
        className={
          `flex h-full w-60 shrink-0 flex-col border-r border-[#202225] bg-[#202225] ` +
          `md:relative md:translate-x-0 ` +
          (isOpen ? 'fixed inset-y-0 left-0 z-40 translate-x-0' : 'fixed inset-y-0 left-0 z-40 -translate-x-full md:translate-x-0') +
          ' transition-transform'
        }
        aria-label="사이드바"
      >
        <div className="shrink-0">{top}</div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        <div className="shrink-0 border-t border-[#2c2e35]">{bottom}</div>
      </aside>
    </>
  );
}
```

```tsx
// apps/web/src/components/layout/__tests__/SidebarShell.test.tsx
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SidebarShell } from '../SidebarShell';

describe('SidebarShell', () => {
  it('top/children/bottom 3 영역 모두 렌더', () => {
    render(
      <SidebarShell top={<div>TOP</div>} bottom={<div>BOTTOM</div>}>
        <div>MIDDLE</div>
      </SidebarShell>
    );
    expect(screen.getByText('TOP')).toBeInTheDocument();
    expect(screen.getByText('MIDDLE')).toBeInTheDocument();
    expect(screen.getByText('BOTTOM')).toBeInTheDocument();
  });

  it('aria-label 사이드바', () => {
    render(<SidebarShell top={null} bottom={null}><div /></SidebarShell>);
    expect(screen.getByLabelText('사이드바')).toBeInTheDocument();
  });
});
```

- [ ] **Step 2: ProfileFooter 추출**

현재 Sidebar.tsx 안의 UserPanel (line 619) 함수를 별도 파일로 추출. import는 그대로 유지하되 외부에서도 사용 가능하도록 export:

```tsx
// apps/web/src/components/layout/ProfileFooter.tsx
// Sidebar.tsx:619~ UserPanel 로직을 그대로 이전. props 인터페이스는 기존과 동일.
// 작성 시 Sidebar.tsx 해당 구간을 정확히 복사 후 default export 대신 named export.
```

**Important:** Sidebar.tsx의 UserPanel 함수 전체(시작 line 619, 종료 line은 grep으로 확인)를 신규 파일로 그대로 이전. props 시그니처 유지. Sidebar.tsx에서는 import해서 사용.

- [ ] **Step 3: Sidebar.tsx에서 ProfileFooter import 사용**

기존 UserPanel 정의 삭제 + import 교체:

```tsx
import { ProfileFooter } from './ProfileFooter';
// 기존 <UserPanel ... /> 호출을 <ProfileFooter ... />로 교체
```

- [ ] **Step 4: 테스트 통과 확인**

```bash
pnpm --filter @campfire/web exec vitest run src/components/layout/__tests__/SidebarShell.test.tsx
```

Expected: PASS (2 tests).

- [ ] **Step 5: 기존 동작 회귀 없음 확인**

dev 서버에서 사이드바 하단 프로필 영역(상태 변경, 로그아웃 등)이 그대로 동작.

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/components/layout/SidebarShell.tsx \
        apps/web/src/components/layout/ProfileFooter.tsx \
        apps/web/src/components/layout/__tests__/SidebarShell.test.tsx \
        apps/web/src/components/layout/Sidebar.tsx
git commit -m "refactor(layout): SidebarShell + ProfileFooter 추출 — 동작 변경 없음"
```

---

## Task 9: ClassDropdown — 클래스 선택 + ⚙ 설정 통합

**Files:**
- Create: `apps/web/src/components/layout/ClassDropdown.tsx`
- Create: `apps/web/src/components/layout/__tests__/ClassDropdown.test.tsx`

- [ ] **Step 1: 테스트 작성**

```tsx
// apps/web/src/components/layout/__tests__/ClassDropdown.test.tsx
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ClassDropdown } from '../ClassDropdown';

const classes = [
  { classId: 'c1', className: 'Frontend 부트캠프 7기', role: 'STUDENT' as const },
  { classId: 'c2', className: 'Backend 부트캠프 3기', role: 'INSTRUCTOR' as const },
];

describe('ClassDropdown', () => {
  it('현재 클래스명이 트리거에 표시됨', () => {
    render(<ClassDropdown classes={classes} currentClassId="c1" onSelectClass={() => {}} onOpenSettings={() => {}} canOpenSettings={false} />);
    expect(screen.getByRole('button', { name: /Frontend 부트캠프 7기/ })).toBeInTheDocument();
  });

  it('클릭 시 다른 클래스 목록 노출', () => {
    render(<ClassDropdown classes={classes} currentClassId="c1" onSelectClass={() => {}} onOpenSettings={() => {}} canOpenSettings={false} />);
    fireEvent.click(screen.getByRole('button', { name: /Frontend/ }));
    expect(screen.getByText('Backend 부트캠프 3기')).toBeInTheDocument();
  });

  it('다른 클래스 선택 시 onSelectClass 호출', () => {
    const onSelect = vi.fn();
    render(<ClassDropdown classes={classes} currentClassId="c1" onSelectClass={onSelect} onOpenSettings={() => {}} canOpenSettings={false} />);
    fireEvent.click(screen.getByRole('button', { name: /Frontend/ }));
    fireEvent.click(screen.getByText('Backend 부트캠프 3기'));
    expect(onSelect).toHaveBeenCalledWith('c2');
  });

  it('canOpenSettings=true일 때만 ⚙ 클래스 설정 항목 노출', () => {
    const { rerender } = render(<ClassDropdown classes={classes} currentClassId="c1" onSelectClass={() => {}} onOpenSettings={() => {}} canOpenSettings={false} />);
    fireEvent.click(screen.getByRole('button', { name: /Frontend/ }));
    expect(screen.queryByText('⚙ 클래스 설정')).not.toBeInTheDocument();
    rerender(<ClassDropdown classes={classes} currentClassId="c1" onSelectClass={() => {}} onOpenSettings={() => {}} canOpenSettings={true} />);
    fireEvent.click(screen.getByRole('button', { name: /Frontend/ }));
    expect(screen.getByText('⚙ 클래스 설정')).toBeInTheDocument();
  });

  it('⚙ 클래스 설정 클릭 시 onOpenSettings 호출', () => {
    const onOpen = vi.fn();
    render(<ClassDropdown classes={classes} currentClassId="c1" onSelectClass={() => {}} onOpenSettings={onOpen} canOpenSettings />);
    fireEvent.click(screen.getByRole('button', { name: /Frontend/ }));
    fireEvent.click(screen.getByText('⚙ 클래스 설정'));
    expect(onOpen).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 컴포넌트 구현**

```tsx
// apps/web/src/components/layout/ClassDropdown.tsx
'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Settings } from 'lucide-react';

export interface ClassDropdownClass {
  classId: string;
  className: string;
  role: 'STUDENT' | 'INSTRUCTOR' | 'MANAGER';
}

interface ClassDropdownProps {
  classes: ClassDropdownClass[];
  currentClassId: string | null;
  onSelectClass: (classId: string) => void;
  onOpenSettings: () => void;
  canOpenSettings: boolean;
}

export function ClassDropdown({
  classes, currentClassId, onSelectClass, onOpenSettings, canOpenSettings,
}: ClassDropdownProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const current = classes.find((c) => c.classId === currentClassId);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (!wrapperRef.current) return;
      if (!wrapperRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-12 w-full items-center justify-between gap-2 border-b border-[#2c2e35] px-3 text-sm font-medium text-white hover:bg-white/[0.03]"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="truncate">{current?.className ?? '클래스 선택'}</span>
        <ChevronDown size={14} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-lg border border-[#3a3c43] bg-[#2c2e35] py-1 shadow-lg"
        >
          {classes.filter((c) => c.classId !== currentClassId).map((c) => (
            <button
              key={c.classId}
              type="button"
              role="menuitem"
              onClick={() => { setOpen(false); onSelectClass(c.classId); }}
              className="block w-full truncate px-3 py-2 text-left text-sm text-zinc-200 hover:bg-white/[0.04]"
            >
              {c.className}
            </button>
          ))}
          {classes.length > 1 && canOpenSettings && (
            <div className="my-1 border-t border-[#3a3c43]" />
          )}
          {canOpenSettings && (
            <button
              type="button"
              role="menuitem"
              onClick={() => { setOpen(false); onOpenSettings(); }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-zinc-300 hover:bg-white/[0.04]"
            >
              <Settings size={14} />
              <span>⚙ 클래스 설정</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
```

- [ ] **Step 3: 테스트 통과 확인**

```bash
pnpm --filter @campfire/web exec vitest run src/components/layout/__tests__/ClassDropdown.test.tsx
```

Expected: PASS (5 tests).

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/components/layout/ClassDropdown.tsx \
        apps/web/src/components/layout/__tests__/ClassDropdown.test.tsx
git commit -m "feat(layout): ClassDropdown — 현재 클래스 + 다른 클래스 + ⚙ 클래스 설정"
```

---

## Task 10: ChatSidebar 추출 — 기존 Sidebar 채널/DM 영역

> Sidebar.tsx는 860줄. 모든 채널/DM/검색 등의 본문을 `ChatSidebar`로 옮긴다. SidebarShell + ClassDropdown + ProfileFooter는 다음 task에서 결합.

**Files:**
- Create: `apps/web/src/components/layout/sidebars/ChatSidebar.tsx`
- Modify: `apps/web/src/components/layout/Sidebar.tsx` (대폭 슬림화)

- [ ] **Step 1: ChatSidebar 신규 파일에 본문 이전**

`Sidebar.tsx`의 채널 목록 + DM 목록 + 채널 만들기 등의 JSX 영역을 `ChatSidebar.tsx`로 그대로 이전.

대략적 인터페이스 (props는 Sidebar의 현재 props에서 채널/DM 관련만 추림):

```tsx
// apps/web/src/components/layout/sidebars/ChatSidebar.tsx
'use client';
// Sidebar.tsx의 채널 그룹·DM·즐겨찾기 영역을 그대로 이전.
// props는 기존 Sidebar props 중 채널/DM 관련 항목 (channels, selectedChannelId, onChannelClick, voice 관련 등) 동일.
// ClassDropdown/Settings/Profile 관련 props는 받지 않음 (SidebarShell에 위임).
```

**Important:** Sidebar.tsx의 현재 본문(상단 클래스 선택 ListItem, 채널 그룹, DM 그룹, 채널 만들기 버튼 등)을 정확히 옮기되, 다음 영역은 **남겨두지 않음**:
- 클래스 목록(상단 ListItem) — ClassDropdown으로 대체
- UserPanel/ProfileFooter — 이미 추출됨
- 클래스 설정 버튼 (Sidebar.tsx:750 부근) — ClassDropdown으로 대체
- 클래스 설정 Modal 자체(line 546) — AppShell 또는 SidebarShell 상위로 이전 (state 호스팅은 ClassDropdown 호출자 = AppShell)

- [ ] **Step 2: Sidebar.tsx 슬림화 — 호환 wrapper로 잠시 유지**

기존 `Sidebar` export는 유지하되, 내부에서 SidebarShell + ClassDropdown + ChatSidebar + ProfileFooter를 조립하도록 변경. 다음 task에서 AppShell이 SidebarShell을 직접 사용하면 Sidebar.tsx는 점진 제거.

또는 이번 step에서 바로 AppShell이 SidebarShell을 직접 사용하고 Sidebar.tsx는 삭제 — 단, 한 번에 변경 시 회귀 위험. 안전한 경로: Sidebar.tsx wrapper 유지.

- [ ] **Step 3: ClassSettingsModal state 이전**

Sidebar.tsx:546의 modal state(`isClassSettingsOpen`, `classSettingsTab` 등)를 AppShell로 이전. Sidebar 또는 ClassDropdown은 `onOpenSettings` 콜백만 받음.

```tsx
// AppShell.tsx 추가:
const [isClassSettingsOpen, setIsClassSettingsOpen] = useState(false);
const [classSettingsTab, setClassSettingsTab] = useState<TabId | undefined>();

// ...

<ClassSettingsModal
  open={isClassSettingsOpen}
  classId={selectedClassId}
  initialTab={classSettingsTab}
  onClose={() => setIsClassSettingsOpen(false)}
/>
```

- [ ] **Step 4: 기존 동작 회귀 확인**

dev 서버 — 채팅 탭에서 채널 목록, DM, 채널 만들기, 클래스 설정 모달 진입 모두 정상 동작 확인.

- [ ] **Step 5: typecheck + test**

```bash
pnpm typecheck && pnpm --filter @campfire/web test
```

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/components/layout/
git commit -m "refactor(layout): ChatSidebar 추출 + ClassSettingsModal state를 AppShell로 이전"
```

---

## Task 11: 7개 스텁 사이드바 (LoungeSidebar, VideoSidebar, 5개 신규 탭 사이드바)

**Files:**
- Create: `apps/web/src/components/layout/sidebars/LoungeSidebar.tsx`
- Create: `apps/web/src/components/layout/sidebars/VideoSidebar.tsx`
- Create: `apps/web/src/components/layout/sidebars/AttendanceSidebar.tsx`
- Create: `apps/web/src/components/layout/sidebars/QuizSidebar.tsx`
- Create: `apps/web/src/components/layout/sidebars/LabSidebar.tsx`
- Create: `apps/web/src/components/layout/sidebars/TilSidebar.tsx`
- Create: `apps/web/src/components/layout/sidebars/CaSidebar.tsx`

- [ ] **Step 1: 공통 더미 사이드바 컴포넌트 패턴**

각 사이드바는 spec의 LNB 메뉴 라벨만 더미 버튼으로 표시. 클릭 시 no-op + tooltip "준비 중". 예시(AttendanceSidebar):

```tsx
// apps/web/src/components/layout/sidebars/AttendanceSidebar.tsx
const ITEMS = [
  { id: 'today', label: '오늘' },
  { id: 'history', label: '출석 히스토리' },
  { id: 'early-leave', label: '조퇴 신청' },
  { id: 'absence', label: '공결 신청' },
  { id: 'correction', label: '출석 정정 신청' },
  { id: 'certificate', label: '수강증명서 발급' },
  { id: 'progress', label: '수료 조건 진척도' },
];

export function AttendanceSidebar() {
  return (
    <nav aria-label="출석 메뉴" className="p-2">
      <p className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
        출석 허브
      </p>
      <ul className="mt-1 space-y-px">
        {ITEMS.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              title="준비 중"
              className="flex w-full cursor-not-allowed items-center rounded px-2 py-1.5 text-sm text-zinc-500 hover:bg-white/[0.03]"
            >
              {item.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
```

- [ ] **Step 2: 동일 패턴으로 나머지 6개 사이드바 작성**

spec 기반 ITEMS 목록(각 탭의 LNB 표에서):

- **LoungeSidebar**: 메인 광장 / 작업 공간 / 휴게실 / 본인 위치
- **VideoSidebar**: 🔴 오늘 수업 / 자료실 / 녹화 다시 보기 / 강의 QnA
- **QuizSidebar**: 오늘 퀴즈 / 히스토리 / 내 성장
- **LabSidebar**: 오늘 실습 / 📌 본인 분반: 1무리 / 다른 분반 풀어보기 / 히스토리 / 도움
- **TilSidebar**: 오늘 TIL / 복습용 노트 / 히스토리 / 🏆 우수 TIL / 📋 TIL 공유 게시판
- **CaSidebar**: 📋 CA 일정 게시판 / 💌 1on1 신청 / 참여 히스토리

라벨에서 이모지는 spec과 동일하게 유지.

- [ ] **Step 3: AppShell에서 탭별 사이드바 선택 렌더**

AppShell.tsx에서 SidebarShell의 children으로 활성 탭에 맞는 사이드바를 렌더:

```tsx
import { ChatSidebar } from './sidebars/ChatSidebar';
import { LoungeSidebar } from './sidebars/LoungeSidebar';
import { VideoSidebar } from './sidebars/VideoSidebar';
import { AttendanceSidebar } from './sidebars/AttendanceSidebar';
import { QuizSidebar } from './sidebars/QuizSidebar';
import { LabSidebar } from './sidebars/LabSidebar';
import { TilSidebar } from './sidebars/TilSidebar';
import { CaSidebar } from './sidebars/CaSidebar';

function ActiveSidebar({ activeTab, chatProps }: { activeTab: TabId; chatProps: ChatSidebarProps }) {
  switch (activeTab) {
    case 'chat': return <ChatSidebar {...chatProps} />;
    case 'lounge': return <LoungeSidebar />;
    case 'video': return <VideoSidebar />;
    case 'attendance': return <AttendanceSidebar />;
    case 'quiz': return <QuizSidebar />;
    case 'lab': return <LabSidebar />;
    case 'til': return <TilSidebar />;
    case 'ca': return <CaSidebar />;
  }
}
```

기존 `<Sidebar ... />` 사용처를 `<SidebarShell top={<ClassDropdown ... />} bottom={<ProfileFooter ... />}> <ActiveSidebar ... /> </SidebarShell>`로 교체.

- [ ] **Step 4: dev 스모크 — 각 탭 사이드바 노출 확인**

`/c/cls-frontend-7/{chat|lounge|video|attendance|quiz|lab|til|ca}` 각각 접속 — 사이드바의 LNB가 탭에 맞게 바뀌는지 확인. 채팅 탭은 기존과 동일.

- [ ] **Step 5: typecheck + test**

```bash
pnpm typecheck && pnpm --filter @campfire/web test
```

- [ ] **Step 6: 커밋**

```bash
git add apps/web/src/components/layout/sidebars apps/web/src/components/layout/AppShell.tsx
git commit -m "feat(layout): 탭별 LNB 사이드바 8종 — chat 외 7개는 spec 메뉴 라벨 더미"
```

---

## Task 12: Sidebar.tsx wrapper 제거 (최종 정리)

> Task 10에서 호환 wrapper로 남긴 Sidebar.tsx를 완전 제거.

**Files:**
- Delete: `apps/web/src/components/layout/Sidebar.tsx`
- Modify: 잔존 import 자리 (있다면)

- [ ] **Step 1: 잔존 사용처 확인**

```bash
grep -rn "from '@/components/layout/Sidebar'\|from './Sidebar'" apps/web/src 2>/dev/null
```

기대: 0 hits. 있다면 직접 SidebarShell + ActiveSidebar 조립으로 교체.

- [ ] **Step 2: 파일 삭제**

```bash
git rm apps/web/src/components/layout/Sidebar.tsx
```

- [ ] **Step 3: typecheck**

```bash
pnpm typecheck
```

Expected: exit 0.

- [ ] **Step 4: 커밋**

```bash
git commit -m "refactor(layout): Sidebar.tsx 제거 — SidebarShell + ActiveSidebar로 완전 대체"
```

---

## Task 13: 통합 검증 (vitest 통합 + 수동 브라우저 스모크)

> Playwright은 본 리포에 설정되어 있지 않으므로 vitest 단위·통합 + chrome-devtools MCP 또는 수동 브라우저 스모크로 대체.

**Files:** —

- [ ] **Step 1: pnpm verify 통과 확인 (lint + typecheck + 모든 단위 테스트)**

```bash
pnpm verify
```

Expected: exit 0. Task 1·5·8·9에서 추가된 단위 테스트 모두 PASS여야 함.

- [ ] **Step 2: dev 서버 기동 + 8탭 URL 직접 진입 스모크**

```bash
pnpm dev
```

브라우저(또는 chrome-devtools MCP)로 다음 8개 URL 차례 접속, 각 탭바의 활성 탭 라벨이 일치하는지 확인:
- `/c/cls-frontend-7/chat/ch-general` → 활성 "채팅"
- `/c/cls-frontend-7/lounge` → 활성 "라운지"
- `/c/cls-frontend-7/attendance` → 활성 "출석" + "준비 중" 카드 노출
- `/c/cls-frontend-7/quiz` → 활성 "퀴즈" + "준비 중" 카드
- `/c/cls-frontend-7/video` → 활성 "강의"
- `/c/cls-frontend-7/lab` → 활성 "실습" + "준비 중" 카드
- `/c/cls-frontend-7/til` → 활성 "TIL" + "준비 중" 카드
- `/c/cls-frontend-7/ca` → 활성 "CA" + "준비 중" 카드

- [ ] **Step 3: legacy redirect 동작 확인**

브라우저 주소창에 `/channels/cls-frontend-7/ch-general` 직접 입력 → 응답 후 URL이 `/c/cls-frontend-7/chat/ch-general`로 변경되어 있어야 함.

curl로도 확인:

```bash
curl -sS -o /dev/null -w "status=%{http_code} location=%{redirect_url}\n" -I http://localhost:3000/channels/cls-frontend-7/ch-general
```

Expected: status=308, location=`http://localhost:3000/c/cls-frontend-7/chat/ch-general`.

- [ ] **Step 4: DM 쿠키 redirect 동작 확인**

1. 브라우저로 `/c/cls-frontend-7/chat` 한 번 접속 (쿠키 기록)
2. devtools에서 `document.cookie`에 `lastActiveClassId=cls-frontend-7` 확인
3. `/dm/<실제 DM ID>` 접속 → `/c/cls-frontend-7/dm/<id>`로 redirect
4. devtools Application > Cookies에서 쿠키 삭제
5. `/dm/<DM ID>` 다시 접속 → 첫 enrollment 클래스로 redirect (cls-frontend-7이 첫 클래스면 동일 URL)

- [ ] **Step 5: 카메라/LiveKit 영속성 확인 (핵심)**

세션 영속성 — PR 261과 직접 연관된 검증:
1. `/c/cls-frontend-7/lounge` 진입 → "라운지 입장" 클릭 → LiveKit 연결 완료 대기
2. devtools Network 탭을 열고 WebSocket 연결을 확인 (LiveKit WS는 wss://...)
3. 탭바에서 "채팅" 클릭 → URL이 `/c/cls-frontend-7/chat/...`로 변경되어도 LiveKit WS는 끊기지 않아야 함 (Network 탭에서 WS 연결 유지 확인)
4. 다시 "라운지" 탭 클릭 → 캔버스 즉시 표시, 재연결 없음
5. 클래스 드롭다운에서 다른 클래스 선택 → 라운지 WS는 의도된 disconnect (정상), 새 클래스 layout 안에서는 다시 새로 연결

WS가 step 3에서 끊겼다면 영속 layout이 작동하지 않는 것 — Task 2의 (chat) → (app) 개명 또는 Task 5의 activeTab 파생 로직에 문제. 디버그 필요.

- [ ] **Step 6: 모바일 폭 8탭 스크롤 확인**

devtools에서 모바일 모드(예: iPhone 14, 390px)로 전환:
- 하단 탭바가 가로 스크롤 가능
- 활성 탭을 변경하면 해당 탭이 가운데로 자동 스크롤됨
- 모든 탭(8개) 라벨이 잘리지 않고 보임

- [ ] **Step 7: 커밋 (해당 task에서 코드 변경 없으면 skip)**

코드 변경 없는 경우 skip. 검증 중 발견된 버그 수정 있으면 별도 커밋.

---

## Task 14: 변경 요약 & PR

**Files:** —

- [ ] **Step 1: WORKLOG 갱신**

`WORKLOG.md`에 한 줄 추가:

```markdown
- 2026-05-18: 탭 URL 라우팅 + 8탭 골격 + Sidebar 분할. spec/tabs-spec.md v1.1의 8탭 진입 가능. 5개 스텁은 "준비 중" 카드. PIP/디자인 시스템/Admin은 별도 plan.
```

- [ ] **Step 2: 변경 영향 범위 grep으로 확인**

```bash
git diff main --stat | head -30
```

대규모 변경 — 30~50개 파일 예상. 의도 외 변경 없는지 review.

- [ ] **Step 3: PR 261과의 충돌 점검 (구현 끝 시점)**

```bash
git fetch origin
git log origin/main..HEAD --oneline | head
gh pr view 261 --json mergeable,mergeStateStatus
```

만약 PR 261이 main에 머지됐다면 rebase. 충돌 영역(카메라/AppShell)은 해당 PR의 변경을 살리는 방향으로 해결.

- [ ] **Step 4: PR 생성**

```bash
git push -u origin feature/tab-routing-restructure
gh pr create --title "feat(layout): URL 기반 8탭 라우팅 + Sidebar 분할" --body "$(cat <<'EOF'
## Summary
- tabs-spec.md v1.1의 8탭(채팅·라운지·출석·퀴즈·강의·실습·TIL·CA) 진입 가능
- `(chat)` → `(app)` 그룹 개명, `/c/[classId]/[tab]` URL 도입, AppShell의 activeTab을 pathname 파생으로
- 5개 신규 탭은 spec LNB 라벨 + "준비 중" 메인 스텁
- Sidebar 860줄 → SidebarShell + ClassDropdown + ProfileFooter + 8개 탭별 사이드바로 분할
- 클래스 설정 진입을 ClassDropdown 내 "⚙ 클래스 설정"으로 통합
- `/channels/[c]/[ch]` 308 redirect, `/dm/[ch]` 쿠키 기반 redirect
- LiveKit/카메라/라운지 세션은 모든 탭 전환에서 영속 (AppShell이 [classId] 위쪽 layout에서 1회 마운트)

## Out of scope
- 5개 스텁 탭의 실제 기능 구현
- PIP 통합 (spec §11) — PR 261 카메라 작업과 별도
- Admin 영역
- 디자인 시스템 (Drawer/Calendar/Chart 등)

## Test plan
- [ ] dev 서버에서 8개 탭 URL 직접 입력 시 활성 상태 정확
- [ ] 라운지 입장 → 탭 전환 → 복귀 시 LiveKit 세션 유지
- [ ] legacy `/channels/[c]/[ch]` 접속 시 새 URL로 308 redirect
- [ ] `/dm/[ch]` 글로벌 진입 시 lastActiveClassId 쿠키 또는 첫 enrollment 클래스로 redirect
- [ ] 클래스 드롭다운에서 다른 클래스 선택 시 현재 탭 보존하며 이동
- [ ] 모바일 폭에서 8탭 가로 스크롤 + 활성 탭 중앙 정렬 동작
EOF
)"
```

- [ ] **Step 5: 작업 완료**

PR URL을 결과로 보고하고 사용자 리뷰 대기.

---

## Self-Review (작성자 체크리스트)

### Spec coverage
- ✅ spec §0 1뎁스 8탭 + TabBar 확장 → Task 4
- ✅ spec §1 채팅 LNB → Task 10 (ChatSidebar 추출, 본문 그대로)
- ✅ spec §2 라운지 LNB 더미 → Task 11 (LoungeSidebar)
- ✅ spec §3 출석 LNB 7개 더미 → Task 11 (AttendanceSidebar)
- ✅ spec §4 퀴즈 LNB 3개 더미 → Task 11 (QuizSidebar)
- ✅ spec §5 강의 LNB 4개 더미 → Task 11 (VideoSidebar)
- ✅ spec §6 실습 LNB 5개 더미 → Task 11 (LabSidebar)
- ✅ spec §7 TIL LNB 5개 더미 → Task 11 (TilSidebar)
- ✅ spec §8 CA LNB 3개 더미 → Task 11 (CaSidebar)
- ✅ 메인 스텁 → Task 7
- ⏭ spec §9 Admin — out of scope
- ⏭ spec §11 PIP — out of scope (PR 261)
- ✅ URL 라우팅 + 영속 layout → Task 2~5
- ✅ Legacy redirect + DM 쿠키 → Task 6
- ✅ ClassDropdown + ⚙ 설정 → Task 9, 10
- ✅ 모바일 가로 스크롤 → Task 4

### 알려진 위험
- Sidebar.tsx 860줄 분할(Task 10) — 채널/DM 영역의 UserPanel·VoicePanel 호출, 즐겨찾기, 검색 등 부수 기능 누락 위험. Task 10 step 4의 회귀 확인 중요.
- PR 261과 AppShell.tsx 충돌 가능 — Task 0 step 2에서 사전 파악, 필요 시 plan을 PR 261 머지 후로 보류.
- DM redirect 페이지가 server component인데 prisma 직접 호출 — 부하 크진 않으나 캐시 정책(`dynamic = 'force-dynamic'`) 필요할 수 있음. 동작 확인 후 추가.
