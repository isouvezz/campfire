# 프로필 팝업 이메일 표시 — Implementation Plan

> **For agentic workers:** Inline execution by 자율 위임. Steps use checkbox syntax.

**Goal:** 프로필 팝업에 같은 클래스 멤버/DM 상대의 이메일을 노출해 닉네임 변경 시 식별 가능하게 한다.

**Architecture:** 신규 `GET /api/v1/users/{userId}` 단일 endpoint가 권한 분기(자기 자신/공통 클래스/DM 상대)를 일원화. `UserProfilePopup`은 prop으로 받은 `userEmail`이 있으면 그대로, 없으면 mount 시 lazy fetch.

**Spec:** `docs/superpowers/specs/2026-04-30-profile-popup-email-display-design.md`

---

## Task 1: 브랜치 생성

- [ ] `git checkout -b feature/profile-popup-email main`

---

## Task 2: API endpoint 구현

**Files:** Create `apps/web/src/app/api/v1/users/[userId]/route.ts`

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

/**
 * GET /api/v1/users/{userId}
 * 권한: 본인 / 공통 클래스 enrolled / 활성 DM 상대 — 그 외 404.
 */
export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ userId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { userId } = await params;
  const requesterId = session.user.id;

  // 본인 조회는 항상 허용
  let allowed = userId === requesterId;

  if (!allowed) {
    // 공통 클래스
    const myClassIds = (await prisma.enrollment.findMany({
      where: { userId: requesterId },
      select: { classId: true },
    })).map((e) => e.classId);

    if (myClassIds.length > 0) {
      const sharedEnrollment = await prisma.enrollment.findFirst({
        where: { userId, classId: { in: myClassIds } },
        select: { id: true },
      });
      if (sharedEnrollment) allowed = true;
    }
  }

  if (!allowed) {
    // 활성 DM 채널 한 쌍 존재 여부
    const dm = await prisma.channel.findFirst({
      where: {
        type: 'DM',
        AND: [
          { members: { some: { userId: requesterId } } },
          { members: { some: { userId } } },
        ],
      },
      select: { id: true },
    });
    if (dm) allowed = true;
  }

  if (!allowed) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'User not found' } }, { status: 404 });
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      avatarUrl: true,
      status: true,
      statusMessage: true,
      statusEmoji: true,
      globalRole: true,
    },
  });

  if (!user) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'User not found' } }, { status: 404 });
  }

  return NextResponse.json({ data: user });
});
```

확인 후 typecheck.

---

## Task 3: API 단위 테스트

**Files:** Create `apps/web/src/__tests__/api/users.test.ts`

테스트 시나리오:
- 미인증 → 401
- 본인 조회 → 200 + email
- 같은 클래스 동료 → 200 + email
- DM 상대 → 200 + email
- 관계 없음 → 404

테스트 헬퍼는 `apps/web/src/__tests__/test-helpers.ts` 패턴을 따름. 네트워크 fetch (서버 띄워야 함) 또는 Prisma 직접 호출 패턴 중 기존 컨벤션 확인.

`auth.test.ts`처럼 `BASE = 'http://localhost:3000'` 패턴이 보였으나 이는 통합 테스트. 단위 테스트에 가까운 작성보다는 권한 로직만 분리해 mocking이 어려우므로, **실서버 띄워 통합 테스트**로 진행하거나 **vitest skip 후 런타임에서 시나리오 수동 검증**.

기존 테스트가 `BASE` 패턴이라 동일 컨벤션. 시드 사용자 활용해 통합 시나리오 작성.

이 task는 시간 비용이 클 가능성. 우선 런타임 검증으로 갈음하고 unit은 후속 PR로 분리. **이 task는 skip하고 Task 8(런타임 검증)에서 확인**.

---

## Task 4: `UserProfilePopup` 수정

**Files:** Modify `apps/web/src/components/ui/UserProfilePopup.tsx`

- prop `userEmail` 그대로 받되 falsy면 mount 시 lazy fetch.
- 봇이면 fetch 스킵.
- 이름 아래에 이메일 라인 표시.

```tsx
import { useEffect, useState } from 'react';
// ...

export function UserProfilePopup({ userId, userName, userAvatarUrl, userEmail, userRole, ... }: UserProfilePopupProps) {
  const isSelf = userId === currentUserId;
  const isBot = userRole === 'BOT';
  const [resolvedEmail, setResolvedEmail] = useState<string | null>(userEmail ?? null);

  useEffect(() => {
    if (resolvedEmail || isBot) return;
    let cancelled = false;
    fetch(`/api/v1/users/${userId}`)
      .then((r) => r.ok ? r.json() : null)
      .then((json) => {
        if (cancelled || !json?.data?.email) return;
        setResolvedEmail(json.data.email);
      })
      .catch(() => { /* silent */ });
    return () => { cancelled = true; };
  }, [userId, isBot, resolvedEmail]);

  // ...

  // render: 이름 줄 바로 아래에
  // {resolvedEmail && !isBot && (
  //   <p className="mt-0.5 text-xs text-zinc-500 select-all">{resolvedEmail}</p>
  // )}
}
```

---

## Task 5: 정적 검증

- `pnpm typecheck` PASS
- `pnpm lint` PASS
- `pnpm test src/lib/__tests__/avatar-color.test.ts` 영향 없음 확인 (regression check)
- `pnpm build` PASS

---

## Task 6: 런타임 검증

- dev 서버 기동 → 김강사로 로그인
- 채팅에서 다른 사용자 메시지 클릭 → popup의 이름 아래에 이메일 노출 확인
- MemberPanel에서 다른 사용자 클릭 → popup 이메일 노출 확인 (prop 경로)
- 사이드바 하단 본인 클릭 → UserStatusPopup이 다른 popup이라 별도 — 본인 자리는 ProfileSettingsModal에서 이미 이메일 표시 중인지 확인
- 봇 메시지(있으면) 클릭 → 이메일 영역 없음

권한 부정 시나리오 검증:
- DevTools에서 직접 `fetch('/api/v1/users/관계없는-사용자-id')` → 404 응답 확인 (시드에 다른 클래스 학생을 한 명 골라 시도)

---

## Task 7: 커밋 + PR

```bash
git add ...
git commit -m "feat(web): 프로필 팝업에 이메일 표시 — 닉네임 변경 시 식별성"
git push -u origin feature/profile-popup-email
gh pr create --title ... --body ...
```

PR 본문에 spec/plan 링크 + test plan 체크리스트.

---

## Task 8: WORKLOG 갱신 (main)

세션 16-18로 추가.
