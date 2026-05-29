# 멤버 역할 관리 고도화 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ADMIN·매니저가 설정 모달 멤버 탭에서 다른 사용자의 역할(강사·보조강사·매니저·멘토·수강생)을 드롭다운으로 변경할 수 있게 한다.

**Architecture:** 권한 규칙을 `packages/shared`의 순수 함수 `getAssignableRoles`로 단일화하여 UI(드롭다운 선택지)와 API(검증)가 같은 규칙을 사용한다. UI는 역할 배지 클릭 → `PortalPopover` 드롭다운, 선택 즉시 PATCH + 낙관적 업데이트.

**Tech Stack:** TypeScript, Next.js App Router (API route), React, Tailwind, Prisma(Enrollment), vitest, `@campfire/shared`.

설계 문서: `docs/superpowers/specs/2026-05-29-member-role-management-design.md`

---

## File Structure

- `packages/shared/src/role-presentation.ts` — `getAssignableRoles` 추가 (권한 규칙 단일 진실 공급원)
- `packages/shared/src/role-presentation.test.ts` — 새 단위 테스트 (Create)
- `apps/web/src/app/api/v1/classes/[classId]/members/[userId]/role/route.ts` — `getAssignableRoles` 사용으로 재작성
- `apps/web/src/app/api/v1/classes/[classId]/members/[userId]/role/route.test.ts` — 권한 테스트 (Create)
- `apps/web/src/components/ui/ClassSettingsModal/tabs/MembersTab.tsx` — 토글 버튼 → 역할 드롭다운
- `apps/web/src/components/ui/ClassSettingsModal/_lib.ts` — `canManageMember` 정리
- `apps/web/src/components/ui/PortalPopover.tsx` — 재사용(수정 없음)

---

## Task 1: `getAssignableRoles` 권한 규칙 함수 (shared)

**Files:**
- Modify: `packages/shared/src/role-presentation.ts`
- Test: `packages/shared/src/role-presentation.test.ts` (Create)

- [ ] **Step 1: 실패하는 테스트 작성**

Create `packages/shared/src/role-presentation.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { getAssignableRoles } from './role-presentation';

describe('getAssignableRoles', () => {
  it('자기 자신은 빈 배열', () => {
    expect(
      getAssignableRoles({ isAdmin: true, actorRole: 'MANAGER', targetRole: 'STUDENT', isSelf: true }),
    ).toEqual([]);
  });

  it('ADMIN은 5역할 전부', () => {
    expect(
      getAssignableRoles({ isAdmin: true, actorRole: null, targetRole: 'STUDENT', isSelf: false }),
    ).toEqual(['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT']);
  });

  it('매니저는 비-매니저 대상에게 매니저 제외 4역할', () => {
    expect(
      getAssignableRoles({ isAdmin: false, actorRole: 'MANAGER', targetRole: 'STUDENT', isSelf: false }),
    ).toEqual(['INSTRUCTOR', 'ASSISTANT', 'MENTOR', 'STUDENT']);
  });

  it('매니저는 다른 매니저를 변경 불가(빈 배열)', () => {
    expect(
      getAssignableRoles({ isAdmin: false, actorRole: 'MANAGER', targetRole: 'MANAGER', isSelf: false }),
    ).toEqual([]);
  });

  it('관리역할 아닌 actor는 권한 없음(빈 배열)', () => {
    expect(
      getAssignableRoles({ isAdmin: false, actorRole: 'MENTOR', targetRole: 'STUDENT', isSelf: false }),
    ).toEqual([]);
    expect(
      getAssignableRoles({ isAdmin: false, actorRole: null, targetRole: 'STUDENT', isSelf: false }),
    ).toEqual([]);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/shared test`
Expected: FAIL — `getAssignableRoles is not a function` / import 에러

- [ ] **Step 3: 최소 구현 추가**

`packages/shared/src/role-presentation.ts` 끝(파일 마지막 줄 `getRoleLabel` 함수 뒤)에 추가:

```ts
const ALL_ROLES: ClassRole[] = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT'];

/**
 * actor가 대상(target)에게 부여할 수 있는 역할 목록.
 * UI(드롭다운 선택지)와 API(검증)가 공유하는 단일 권한 규칙.
 * - 자기 자신: 변경 불가
 * - ADMIN: 5역할 전부(매니저 포함)
 * - 매니저: 매니저 미만(강사·보조강사·멘토·수강생)만, 단 대상이 매니저면 불가
 * - 그 외: 권한 없음
 */
export function getAssignableRoles(params: {
  isAdmin: boolean;
  actorRole: string | undefined | null;
  targetRole: string | undefined | null;
  isSelf: boolean;
}): ClassRole[] {
  const { isAdmin, actorRole, targetRole, isSelf } = params;
  if (isSelf) return [];
  if (isAdmin) return [...ALL_ROLES];
  if (isManagementRole(actorRole)) {
    if (isManagementRole(targetRole)) return [];
    return ['INSTRUCTOR', 'ASSISTANT', 'MENTOR', 'STUDENT'];
  }
  return [];
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/shared test`
Expected: PASS (5 tests)

- [ ] **Step 5: 커밋**

```bash
git add packages/shared/src/role-presentation.ts packages/shared/src/role-presentation.test.ts
git commit -m "feat(shared): getAssignableRoles 역할 변경 권한 규칙 추가"
```

---

## Task 2: API 라우트가 `getAssignableRoles`로 검증

**Files:**
- Modify: `apps/web/src/app/api/v1/classes/[classId]/members/[userId]/role/route.ts` (전체 재작성)
- Test: `apps/web/src/app/api/v1/classes/[classId]/members/[userId]/role/route.test.ts` (Create)

- [ ] **Step 1: 실패하는 테스트 작성**

Create `.../members/[userId]/role/route.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { PATCH } from './route';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { enrollment: { findUnique: vi.fn(), update: vi.fn() } },
}));

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const ctx = (userId = 'target-1') => ({
  params: Promise.resolve({ classId: 'cls-1', userId }),
});

function makeReq(body: unknown): NextRequest {
  return new NextRequest('http://localhost/role', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('PATCH members/[userId]/role', () => {
  beforeEach(() => vi.clearAllMocks());

  it('401 미인증', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect((await PATCH(makeReq({ role: 'MENTOR' }), ctx())).status).toBe(401);
  });

  it('400 유효하지 않은 역할', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin-1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    expect((await PATCH(makeReq({ role: 'KING' }), ctx())).status).toBe(400);
  });

  it('404 대상 없음', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin-1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(null);
    expect((await PATCH(makeReq({ role: 'MENTOR' }), ctx())).status).toBe(404);
  });

  it('ADMIN은 매니저로 승격 가능 (200)', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin-1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(prisma.enrollment.update).mockResolvedValue({ role: 'MANAGER' } as never);
    const res = await PATCH(makeReq({ role: 'MANAGER' }), ctx());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.enrollment.role).toBe('MANAGER');
  });

  it('매니저가 매니저로 승격 시도 → 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'mgr-1', role: 'USER' } } as never);
    // 1st findUnique = target, 2nd = actor
    vi.mocked(prisma.enrollment.findUnique)
      .mockResolvedValueOnce({ role: 'STUDENT' } as never)
      .mockResolvedValueOnce({ role: 'MANAGER' } as never);
    expect((await PATCH(makeReq({ role: 'MANAGER' }), ctx())).status).toBe(403);
  });

  it('매니저가 멘토로 변경 → 200', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'mgr-1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique)
      .mockResolvedValueOnce({ role: 'STUDENT' } as never)
      .mockResolvedValueOnce({ role: 'MANAGER' } as never);
    vi.mocked(prisma.enrollment.update).mockResolvedValue({ role: 'MENTOR' } as never);
    expect((await PATCH(makeReq({ role: 'MENTOR' }), ctx())).status).toBe(200);
  });

  it('매니저가 다른 매니저를 변경 시도 → 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'mgr-1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique)
      .mockResolvedValueOnce({ role: 'MANAGER' } as never) // target = manager
      .mockResolvedValueOnce({ role: 'MANAGER' } as never); // actor = manager
    expect((await PATCH(makeReq({ role: 'STUDENT' }), ctx())).status).toBe(403);
  });

  it('자기 자신 변경 → 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'self-1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    expect((await PATCH(makeReq({ role: 'MENTOR' }), ctx('self-1'))).status).toBe(403);
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `pnpm --filter @campfire/web exec vitest run "src/app/api/v1/classes/[classId]/members/[userId]/role/route.test.ts"`
Expected: FAIL — 기존 라우트는 매니저 승격/매니저로의 변경을 다르게 처리(예: '매니저로 승격'이 400 메시지). 신규 케이스 다수 실패.

- [ ] **Step 3: 라우트 재작성**

Replace the ENTIRE contents of `.../members/[userId]/role/route.ts` with:

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { RoleSchema, getAssignableRoles, type ClassRole } from '@campfire/shared';

export const PATCH = withErrorHandler(
  async (req: Request, { params }: { params: Promise<{ classId: string; userId: string }> }) => {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } },
        { status: 401 },
      );
    }

    const { classId, userId } = await params;
    const isAdmin = session.user.role === 'ADMIN';

    const body = (await req.json().catch(() => ({}))) as { role?: unknown };
    const parsed = RoleSchema.safeParse(body.role);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: 'BAD_REQUEST', message: '유효한 역할이 아닙니다' } },
        { status: 400 },
      );
    }
    const newRole: ClassRole = parsed.data;

    const target = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId, classId } },
    });
    if (!target) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: '대상 enrollment 없음' } },
        { status: 404 },
      );
    }

    const actor = isAdmin
      ? null
      : await prisma.enrollment.findUnique({
          where: { userId_classId: { userId: session.user.id, classId } },
        });

    const assignable = getAssignableRoles({
      isAdmin,
      actorRole: actor?.role,
      targetRole: target.role,
      isSelf: userId === session.user.id,
    });
    if (!assignable.includes(newRole)) {
      return NextResponse.json(
        { error: { code: 'FORBIDDEN', message: '이 역할로 변경할 권한이 없습니다' } },
        { status: 403 },
      );
    }

    const updated = await prisma.enrollment.update({
      where: { userId_classId: { userId, classId } },
      data: { role: newRole },
    });

    return NextResponse.json({
      data: { enrollment: { userId, classId, role: updated.role } },
    });
  },
);
```

주의: ADMIN 경로는 `actor` 조회를 건너뛰므로 테스트에서 `findUnique`는 target 1회만 호출됨. 매니저 경로는 target→actor 순서로 2회 호출(테스트의 `mockResolvedValueOnce` 순서와 일치).

- [ ] **Step 4: 테스트 통과 확인**

Run: `pnpm --filter @campfire/web exec vitest run "src/app/api/v1/classes/[classId]/members/[userId]/role/route.test.ts"`
Expected: PASS (8 tests)

- [ ] **Step 5: 커밋**

```bash
git add "apps/web/src/app/api/v1/classes/[classId]/members/[userId]/role/route.ts" "apps/web/src/app/api/v1/classes/[classId]/members/[userId]/role/route.test.ts"
git commit -m "feat(api): 멤버 역할 변경을 getAssignableRoles로 검증(5역할 지원)"
```

---

## Task 3: 멤버 탭 역할 드롭다운 UI

**Files:**
- Modify: `apps/web/src/components/ui/ClassSettingsModal/tabs/MembersTab.tsx`

- [ ] **Step 1: import 교체**

`MembersTab.tsx` 상단 import 블록(1~8행)을 아래로 교체:

```tsx
'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { Search, UserMinus, Check, ChevronDown } from 'lucide-react';
import { getRoleLabel, getAssignableRoles, RoleSchema, type ClassRole } from '@campfire/shared';
import { getRoleIcon } from '@/lib/role-presentation';
import { useToast } from '@/components/ui/Toast';
import { PortalPopover } from '@/components/ui/PortalPopover';
```

(주: `ArrowRight`·`canManageMember` import 제거, `Check`/`ChevronDown`/`PortalPopover`/`getRoleIcon`/`getAssignableRoles`/`RoleSchema`/`ClassRole` 추가.)

- [ ] **Step 2: viewerRole 해석 + changeRole 낙관적 업데이트로 교체**

`changeRole` 함수(66~84행)를 아래로 교체. `viewerRole`은 멤버 목록에서 본인 enrollment를 찾아 보강한다(`reload`/`kick` 함수는 그대로 유지):

```tsx
  const viewerRoleResolved =
    members.find((m) => m.userId === session?.user?.id)?.role ?? viewerRole;

  async function changeRole(userId: string, role: ClassRole) {
    const prev = members;
    // 낙관적 업데이트
    setMembers((list) => list.map((m) => (m.userId === userId ? { ...m, role } : m)));
    setActionPendingUserId(userId);
    try {
      const res = await fetch(`/api/v1/classes/${classId}/members/${userId}/role`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      if (!res.ok) {
        setMembers(prev); // 롤백
        const j = await res.json().catch(() => null);
        toast(j?.error?.message ?? '역할 변경 실패', 'error');
        return;
      }
      toast(`역할이 ${getRoleLabel(role)}(으)로 변경되었습니다`, 'success');
    } catch {
      setMembers(prev); // 롤백
      toast('네트워크 오류로 역할 변경 실패', 'error');
    } finally {
      setActionPendingUserId(null);
    }
  }
```

- [ ] **Step 3: 역할 배지/액션 영역을 드롭다운으로 교체**

멤버 `map` 내부(123~179행)에서, `const isSelf` ~ `</li>` 블록을 아래로 교체:

```tsx
        {members.map((m) => {
          const isSelf = m.userId === session?.user?.id;
          const assignable = getAssignableRoles({
            isAdmin,
            actorRole: viewerRoleResolved,
            targetRole: m.role,
            isSelf,
          });
          const canManage = assignable.length > 0;
          const pending = actionPendingUserId === m.userId;
          return (
            <li key={m.userId} className="flex items-center gap-3 px-4 py-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-700 text-sm font-semibold text-white">
                {m.name.charAt(0)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-zinc-100">{m.name}</div>
                <div className="truncate text-[11px] text-zinc-500">{m.email}</div>
              </div>
              <RoleSelect
                role={m.role}
                assignable={assignable}
                disabled={pending}
                onSelect={(next) => { if (next !== m.role) void changeRole(m.userId, next); }}
              />
              {canManage ? (
                <button
                  onClick={() => kick(m.userId, m.name)}
                  disabled={pending}
                  title="강퇴"
                  aria-label={`${m.name} 강퇴`}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-red-600/30 px-2 py-1 text-[11px] text-red-400 transition-colors hover:bg-red-600/10 disabled:opacity-50"
                >
                  <UserMinus size={11} />
                </button>
              ) : (
                <span className="shrink-0 text-[10px] text-zinc-600">{isSelf ? '본인' : ''}</span>
              )}
            </li>
          );
        })}
```

- [ ] **Step 4: `RoleSelect` 컴포넌트 추가**

`MembersTab` 함수 닫는 `}` 바로 아래(파일 끝)에 추가:

```tsx
const ROLE_BADGE_CLASS: Record<string, string> = {
  INSTRUCTOR: 'bg-orange-500/15 text-orange-300',
  ASSISTANT: 'bg-amber-500/15 text-amber-300',
  MANAGER: 'bg-sky-500/15 text-sky-300',
  MENTOR: 'bg-emerald-500/15 text-emerald-300',
  STUDENT: 'bg-zinc-700/60 text-zinc-300',
};

function RoleSelect({
  role,
  assignable,
  disabled,
  onSelect,
}: {
  role: string;
  assignable: ClassRole[];
  disabled: boolean;
  onSelect: (next: ClassRole) => void;
}) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const badge = ROLE_BADGE_CLASS[role] ?? 'bg-zinc-700/60 text-zinc-300';
  const interactive = assignable.length > 0 && !disabled;

  // 드롭다운에 보여줄 역할: 부여 가능 역할 + 현재 역할(중복 제거, ClassRole 순서 유지)
  const order = RoleSchema.options;
  const items = order.filter((r) => assignable.includes(r) || r === role);

  if (!interactive) {
    return (
      <span className={`inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium ${badge}`}>
        {getRoleIcon(role)}
        {getRoleLabel(role)}
      </span>
    );
  }

  return (
    <div className="relative shrink-0">
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium transition-opacity hover:opacity-80 disabled:opacity-50 ${badge}`}
      >
        {getRoleIcon(role)}
        {getRoleLabel(role)}
        <ChevronDown size={11} />
      </button>
      <PortalPopover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={btnRef}
        align="right"
        panelClassName="w-40 rounded-lg border border-zinc-700 bg-zinc-800 py-1 shadow-xl"
      >
        {items.map((r) => (
          <button
            key={r}
            role="menuitem"
            onClick={() => { setOpen(false); onSelect(r); }}
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-700"
          >
            {getRoleIcon(r)}
            <span className="flex-1">{getRoleLabel(r)}</span>
            {r === role && <Check size={12} className="text-zinc-400" />}
          </button>
        ))}
      </PortalPopover>
    </div>
  );
}
```

- [ ] **Step 5: typecheck + lint 통과 확인**

Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`
Expected: 0 errors (기존 경고만 허용). `ArrowRight`/`canManageMember` 미사용 import 잔존 시 제거.

- [ ] **Step 6: 커밋**

```bash
git add "apps/web/src/components/ui/ClassSettingsModal/tabs/MembersTab.tsx"
git commit -m "feat(web): 멤버 탭 역할 드롭다운 — 배지 클릭→역할 선택, 즉시 적용"
```

---

## Task 4: `_lib.ts`의 사용하지 않는 `canManageMember` 정리

**Files:**
- Modify: `apps/web/src/components/ui/ClassSettingsModal/_lib.ts`

- [ ] **Step 1: 다른 사용처 확인**

Run: `cd apps/web && grep -rn "canManageMember" src/`
Expected: Task 3 이후 `MembersTab.tsx`에서 더 이상 사용 안 함. 다른 사용처가 있으면 제거하지 말고 유지(이 Task 건너뜀).

- [ ] **Step 2: 사용처 없으면 함수 제거**

다른 사용처가 없을 때만, `_lib.ts`에서 `canManageMember` 함수(8~16행)를 삭제. `canEditClassSettings`와 `isManagementRole` import는 유지(`canEditClassSettings`가 사용 중).

- [ ] **Step 3: typecheck 통과 확인**

Run: `pnpm --filter @campfire/web typecheck`
Expected: PASS (no unused export 에러 없음, 다른 곳 깨지지 않음)

- [ ] **Step 4: 커밋**

```bash
git add "apps/web/src/components/ui/ClassSettingsModal/_lib.ts"
git commit -m "refactor(web): 미사용 canManageMember 제거 — getAssignableRoles로 대체"
```

---

## Task 5: 전체 검증

- [ ] **Step 1: 전체 검증 실행**

Run:
```bash
pnpm --filter @campfire/shared test
pnpm --filter @campfire/web typecheck
pnpm --filter @campfire/web lint
pnpm --filter @campfire/web exec vitest run "src/app/api/v1/classes/[classId]/members/[userId]/role/route.test.ts"
pnpm --filter @campfire/web build
```
Expected: 모두 통과 (lint는 기존 경고만, build 성공).

- [ ] **Step 2: 수동 동작 확인(선택, 배포 후)**

운영/로컬에서 설정 모달 → 멤버 탭:
- ADMIN 계정: 임의 멤버 배지 클릭 → 5역할 드롭다운 → '매니저' 포함 선택 즉시 반영.
- 매니저 계정: 드롭다운에 '매니저' 미노출, 다른 매니저 멤버는 정적 배지.
- 본인 행: 배지 정적('본인').

---

## Self-Review 결과

- **Spec 커버리지**: 권한 규칙(Task 1) / API(Task 2) / 드롭다운 UI·viewerRole 보강·낙관적 업데이트(Task 3) / 중복 정리(Task 4) / 테스트(Task 1·2 + Task 5 검증) — 스펙 전 항목 매핑됨.
- **Placeholder**: 없음(모든 코드 블록 실제 코드).
- **타입 일관성**: `getAssignableRoles` 시그니처가 Task 1 정의와 Task 2·3 호출에서 동일. `ClassRole`·`RoleSchema`는 `@campfire/shared` 기존 export 사용.
- **엣지**: self→403(빈 assignable), 무효 역할→400, 대상 없음→404, 낙관적 롤백 처리됨.
