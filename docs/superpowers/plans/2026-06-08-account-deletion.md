# 회원 탈퇴 (계정 삭제) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 앱 심사(Apple 5.1.1(v)/Google) 충족 — 익명화+비활성화 방식 계정 삭제를 전용 페이지 `/account/delete`로 제공.

**Architecture:** `DELETE /api/v1/users/me`가 본인 계정을 익명화(PII·인증·SSO연결·푸시토큰 제거)+비활성화+세션무효화. 전용 페이지 `/account/delete`가 단일 출처(로그인=확인후 삭제, 로그아웃=안내+로그인). 설정 모달이 이 페이지로 링크. 관리역할/ADMIN은 차단, 탈퇴자는 멤버 목록에서 `isActive` 필터로 숨김.

**Tech Stack:** Next.js App Router, Prisma, NextAuth(`auth`/`signOut`), @campfire/shared(`isManagementRole`), Vitest.

---

## File Structure
- `apps/web/src/app/api/v1/users/me/route.ts` — `DELETE` 핸들러 추가(가드 + 익명화 트랜잭션)
- `apps/web/src/app/account/delete/page.tsx` (신규) — 서버 컴포넌트(auth 분기)
- `apps/web/src/app/account/delete/AccountDeleteFlow.tsx` (신규) — 클라이언트(확인 입력 + 삭제 + signOut)
- `apps/web/src/middleware.ts` — `/account/delete` 공개 허용
- `apps/web/src/components/ui/ProfileSettingsModal.tsx` — "회원 탈퇴" 링크
- 멤버/명단 조회 라우트 — `isActive: true` 필터(전수 grep)
- 테스트: route 단위, 페이지/플로우

---

## Task 1: DELETE 핸들러 — 가드 + 익명화

**Files:**
- Modify: `apps/web/src/app/api/v1/users/me/route.ts`
- Test: `apps/web/src/app/api/v1/users/me/__tests__/delete.test.ts` (신규; 기존 테스트 패턴 따름)

- [ ] **Step 1: 실패 테스트 작성** `delete.test.ts`
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma, mockLogAudit } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findMany: vi.fn() },
    user: { update: vi.fn() },
    deviceToken: { deleteMany: vi.fn() },
    externalIdentity: { deleteMany: vi.fn() },
    $transaction: vi.fn(async (ops: unknown[]) => ops),
  },
  mockLogAudit: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/audit', () => ({ logAudit: mockLogAudit }));
// isManagementRole는 실제 구현 사용(모킹 안 함)

import { DELETE } from '../route';

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
  mockPrisma.enrollment.findMany.mockResolvedValue([{ role: 'STUDENT' }]);
  // $transaction은 전달된 배열을 실행했다고 가정(각 op은 위 mock 호출로 기록됨)
  mockPrisma.$transaction.mockImplementation(async (ops: unknown[]) => ops);
});

describe('DELETE /api/v1/users/me', () => {
  it('미인증 401', async () => {
    mockAuth.mockResolvedValueOnce(null);
    const res = await DELETE();
    expect(res.status).toBe(401);
  });
  it('글로벌 ADMIN 차단(409)', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'u1', role: 'ADMIN' } });
    const res = await DELETE();
    expect(res.status).toBe(409);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });
  it('관리역할(MANAGER) 보유 차단(409)', async () => {
    mockPrisma.enrollment.findMany.mockResolvedValueOnce([{ role: 'MANAGER' }]);
    const res = await DELETE();
    expect(res.status).toBe(409);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });
  it('일반 사용자 — 익명화 필드/자식삭제/세션무효화', async () => {
    const res = await DELETE();
    expect(res.status).toBe(200);
    expect(mockPrisma.deviceToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(mockPrisma.externalIdentity.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    const updArg = mockPrisma.user.update.mock.calls[0][0];
    expect(updArg.where).toEqual({ id: 'u1' });
    expect(updArg.data.email).toBe('deleted+u1@deleted.invalid');
    expect(updArg.data.name).toBe('탈퇴한 사용자');
    expect(updArg.data.passwordHash).toBeNull();
    expect(updArg.data.isActive).toBe(false);
    expect(updArg.data.sessionVersion).toEqual({ increment: 1 });
    expect(mockLogAudit).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', action: 'ACCOUNT_DELETE' }));
  });
});
```

- [ ] **Step 2: 실패 확인** — Run: `pnpm --filter @campfire/web exec vitest run "src/app/api/v1/users/me/__tests__/delete.test.ts"` → FAIL (`DELETE` export 없음)

- [ ] **Step 3: 구현** — `users/me/route.ts` 상단 import 추가:
```ts
import { isManagementRole } from '@campfire/shared';
import { logAudit } from '@/lib/audit';
```
파일 끝에 핸들러 추가:
```ts
export const DELETE = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const userId = session.user.id;

  // 가드: 글로벌 ADMIN은 자가 탈퇴 불가
  if (session.user.role === 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '관리자 계정은 직접 탈퇴할 수 없습니다.' } }, { status: 409 });
  }
  // 가드: 클래스 관리 역할 보유 시 불가(클래스 고아화 방지)
  const enrollments = await prisma.enrollment.findMany({ where: { userId }, select: { role: true } });
  if (enrollments.some((e) => isManagementRole(e.role))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '매니저 권한이 있는 계정은 권한 위임 후 탈퇴할 수 있습니다. 관리자에게 문의하세요.' } }, { status: 409 });
  }

  await prisma.$transaction([
    prisma.deviceToken.deleteMany({ where: { userId } }),
    prisma.externalIdentity.deleteMany({ where: { userId } }),
    prisma.user.update({
      where: { id: userId },
      data: {
        email: `deleted+${userId}@deleted.invalid`,
        name: '탈퇴한 사용자',
        passwordHash: null,
        apiKey: null,
        avatarUrl: null,
        statusMessage: null,
        statusEmoji: null,
        statusExpiresAt: null,
        status: 'OFFLINE',
        loungeCharacter: 'doux',
        loungeColorHue: 0,
        termsAcceptedAt: null,
        termsVersion: null,
        isActive: false,
        sessionVersion: { increment: 1 },
      },
    }),
  ]);

  await logAudit({ userId, action: 'ACCOUNT_DELETE', target: userId });
  return NextResponse.json({ data: { deleted: true } });
});
```

- [ ] **Step 4: 통과 확인** — Run: 위 vitest 명령 → PASS. 또한 `pnpm --filter @campfire/web typecheck`.
- [ ] **Step 5: 커밋**
```bash
git add apps/web/src/app/api/v1/users/me/route.ts apps/web/src/app/api/v1/users/me/__tests__/delete.test.ts
git commit -m "feat(api): 회원 탈퇴 DELETE /users/me — 익명화+비활성화+가드"
```

---

## Task 2: 미들웨어 — `/account/delete` 공개 허용

**Files:** Modify `apps/web/src/middleware.ts`

- [ ] **Step 1: 허용 경로 추가** — 기존 공개 분기의 `path === '/terms'` 옆에 `|| path === '/account/delete'` 추가:
```ts
  if (path === '/' || path === '/maintenance' || path === '/login' || path === '/terms' || path === '/account/delete' || PUBLIC_ASSETS.has(path) || path.startsWith('/opengraph-image') || path.startsWith('/api') || path.startsWith('/sso') || path.startsWith('/oauth') || path.startsWith('/join')) {
    return;
  }
```
(주석에 "/account/delete = 미인증도 삭제 안내 노출(Google 요건)" 한 줄 보강.)

- [ ] **Step 2: typecheck** — Run: `pnpm --filter @campfire/web typecheck` → 통과
- [ ] **Step 3: 커밋**
```bash
git add apps/web/src/middleware.ts
git commit -m "feat(web): /account/delete 공개 경로 허용(미인증 삭제 안내)"
```

---

## Task 3: 클라이언트 플로우 컴포넌트 `AccountDeleteFlow`

**Files:** Create `apps/web/src/app/account/delete/AccountDeleteFlow.tsx`

- [ ] **Step 1: 구현** (클라이언트 — 확인 입력 + 삭제 + signOut)
```tsx
'use client';

import { useState } from 'react';
import { signOut } from 'next-auth/react';

const CONFIRM_WORD = '탈퇴';

export function AccountDeleteFlow() {
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleDelete() {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/v1/users/me', { method: 'DELETE' });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        setError(json?.error?.message ?? '탈퇴 처리에 실패했습니다.');
        setBusy(false);
        return;
      }
      await signOut({ callbackUrl: '/login' });
    } catch {
      setError('서버에 연결할 수 없습니다.');
      setBusy(false);
    }
  }

  return (
    <div className="w-full max-w-sm space-y-4">
      <ul className="space-y-1 text-sm text-zinc-300">
        <li>· 이메일·이름·프로필 등 개인정보가 삭제됩니다.</li>
        <li>· 작성한 메시지는 '탈퇴한 사용자'로 표시되며 복구할 수 없습니다.</li>
        <li>· 이 작업은 즉시 처리되며 되돌릴 수 없습니다.</li>
      </ul>
      <input
        value={confirmText}
        onChange={(e) => setConfirmText(e.target.value)}
        placeholder={`확인을 위해 "${CONFIRM_WORD}" 입력`}
        className="w-full rounded-lg border border-white/15 bg-white/5 px-3.5 py-2.5 text-base sm:text-sm text-white placeholder-white/40 focus:border-red-400/60 focus:outline-none focus:ring-1 focus:ring-red-400/40"
      />
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      <button
        type="button"
        disabled={confirmText !== CONFIRM_WORD || busy}
        onClick={handleDelete}
        className="w-full rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? '처리 중…' : '회원 탈퇴'}
      </button>
    </div>
  );
}
```

- [ ] **Step 2: typecheck** — Run: `pnpm --filter @campfire/web typecheck` (page에서 import 후 확정; 이 단계선 컴포넌트만 추가)
- [ ] **Step 3: 커밋**
```bash
git add apps/web/src/app/account/delete/AccountDeleteFlow.tsx
git commit -m "feat(web): 회원 탈퇴 확인 플로우 컴포넌트"
```

---

## Task 4: 전용 페이지 `/account/delete`

**Files:** Create `apps/web/src/app/account/delete/page.tsx`

- [ ] **Step 1: 구현** (서버 컴포넌트 — auth 분기, 로그인/조인과 동일한 SpaceBackground+AuthHeader 사용)
```tsx
import Link from 'next/link';
import { auth } from '@/lib/auth';
import { SpaceBackground } from '../../_landing/SpaceBackground';
import { AuthHeader } from '../../_landing/AuthHeader';
import { AccountDeleteFlow } from './AccountDeleteFlow';

export const dynamic = 'force-dynamic';

export default async function AccountDeletePage() {
  const session = await auth();
  return (
    <SpaceBackground className="flex min-h-[100dvh] flex-col text-white">
      <AuthHeader />
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center gap-5 px-4 text-center">
        <h1 className="text-xl font-bold">회원 탈퇴</h1>
        {session?.user ? (
          <AccountDeleteFlow />
        ) : (
          <div className="w-full max-w-sm space-y-4">
            <p className="text-sm text-zinc-300">
              캠프파이어 계정과 개인정보를 삭제합니다. 메시지 등 콘텐츠는 '탈퇴한 사용자'로 익명화되어 보존됩니다.
              탈퇴를 진행하려면 로그인하세요.
            </p>
            <Link
              href="/login?callbackUrl=/account/delete"
              className="inline-block w-full rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-500"
            >
              로그인 후 탈퇴 진행
            </Link>
          </div>
        )}
      </main>
    </SpaceBackground>
  );
}
```
> AuthHeader/SpaceBackground 상대경로(`../../_landing/...`)는 구현 시 실제 위치로 확인(로그인/조인 페이지의 import 패턴 참조).

- [ ] **Step 2: 빌드/타입 확인** — Run: `pnpm --filter @campfire/web typecheck` → 통과. (가능하면 `pnpm --filter @campfire/web build` 또는 dev로 `/account/delete` 미인증 200 확인.)
- [ ] **Step 3: 커밋**
```bash
git add apps/web/src/app/account/delete/page.tsx
git commit -m "feat(web): 회원 탈퇴 전용 페이지 /account/delete(Apple+Google)"
```

---

## Task 5: 설정 모달 진입 링크

**Files:** Modify `apps/web/src/components/ui/ProfileSettingsModal.tsx`

- [ ] **Step 1: 진입 항목 추가** — 모달 하단(저장/닫기 영역 아래 또는 별도 섹션)에 위험 스타일 링크 추가. 모달 내 `next/link` 또는 `useRouter`로 `/account/delete` 이동(이동 시 모달은 라우팅으로 자연 해제). 예:
```tsx
// import Link from 'next/link';  // 파일 상단에 없으면 추가
<div className="mt-4 border-t border-control pt-3">
  <Link
    href="/account/delete"
    className="text-sm font-medium text-red-500 hover:text-red-400 hover:underline"
  >
    회원 탈퇴
  </Link>
</div>
```
(모달의 기존 마크업/닫기 핸들러와 일관되게 배치. 모달이 라우팅으로 안 닫히면 onClick에서 onClose 호출 후 router.push.)

- [ ] **Step 2: typecheck + lint** — Run: `pnpm --filter @campfire/web typecheck && pnpm --filter @campfire/web lint`(변경파일 에러 0)
- [ ] **Step 3: 커밋**
```bash
git add apps/web/src/components/ui/ProfileSettingsModal.tsx
git commit -m "feat(web): 설정 모달에 회원 탈퇴 진입 링크"
```

---

## Task 6: 탈퇴자 숨김 — 멤버/명단 `isActive` 필터

**Files:** 멤버/명단 조회 라우트(전수 grep으로 식별)

- [ ] **Step 1: 대상 식별** — Run:
```
grep -rn "enrollment.findMany\|channelMember.findMany\|class.*members\|groupMember.findMany" apps/web/src/app/api --include=*.ts | grep -v test
```
멤버/명단을 사용자에게 노출하는 쿼리(클래스 멤버 목록, 멘션 후보, 그룹 멤버 등)를 식별. (메시지 등 과거 콘텐츠 작성자 표시는 제외 — 익명화 이름으로 그대로.)

- [ ] **Step 2: 필터 추가** — 각 멤버-노출 쿼리의 user 관계/where에 활성 사용자만 남기는 조건 추가. 패턴(관계 경유 예):
```ts
// 예: 클래스 멤버 조회 시
where: { classId, user: { isActive: true } }
// 또는 결과를 user.isActive로 필터
```
누락 없이 일관 적용. 변경한 각 라우트는 기존 테스트 통과 확인.

- [ ] **Step 3: 단위 테스트(대표 1곳)** — 멤버 목록 라우트 테스트에 "isActive=false 사용자는 목록에서 제외" 케이스 추가(기존 모킹 패턴 따름).

- [ ] **Step 4: 확인 + 커밋** — Run: `pnpm --filter @campfire/web typecheck` 및 관련 테스트.
```bash
git add apps/web/src/app/api
git commit -m "feat(web): 탈퇴(비활성) 사용자를 멤버/명단에서 숨김"
```

---

## Task 7: SSO 재가입 동작 검증(코드 변경 없음)

**Files:** Test only — `apps/web/src/lib/sso/resolve-external-login.test.ts`(있으면 보강, 없으면 생략 가능)

- [ ] **Step 1**: 탈퇴 후(이메일 익명화 + externalIdentity 삭제) 동일 SSO 재로그인 시 `findIdentity`·`findUserByEmail` 모두 미스 → `createUserWithIdentity`(신규 계정) 호출됨을 단위로 확인. 기존 resolve-external-login 테스트 구조 따름. (구현 코드 변경 없음 — 회귀 가드.)
- [ ] **Step 2: 커밋**(테스트 추가 시)
```bash
git add apps/web/src/lib/sso
git commit -m "test(sso): 탈퇴 후 재로그인은 신규 계정 생성(회귀 가드)"
```

---

## 최종 검증 (DoD)
- [ ] `pnpm --filter @campfire/web typecheck` 통과 / lint 변경파일 에러 0
- [ ] 신규/관련 단위 테스트 통과
- [ ] (런타임) 미인증 `/account/delete` 200(안내+로그인) / 로그인 후 "탈퇴" 입력→삭제→/login / ADMIN·관리역할 차단 메시지 / 탈퇴자 멤버목록 미노출
- [ ] Play Console 데이터 안전 양식에 `https://campfire.likelion.net/account/delete` 등재(오너)

## 미해결/주의
- 관리역할 차단 범위 = `isManagementRole`(INSTRUCTOR/ASSISTANT/MANAGER). MANAGER만으로 좁히려면 가드 조건만 교체.
- `isActive` 필터 적용 라우트 목록은 Task 6 Step 1 grep 결과로 확정(누락 시 탈퇴자 잔존).
- AuthHeader/SpaceBackground import 경로는 페이지 위치(`app/account/delete/`) 기준 상대경로 실제 확인.
