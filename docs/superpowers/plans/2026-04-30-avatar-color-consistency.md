# 아바타 색상 일관성 정책 — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 같은 사용자는 어디서나 같은 색의 아바타를 갖고, userId가 없으면 `bg-zinc-600` 회색을 갖는 정책을 컴포넌트 계약으로 강제한다.

**Architecture:** `lib/avatar-color.ts`의 `getAvatarColor`가 falsy 입력에 대해 `bg-zinc-600`을 반환하도록 수정하고, `Avatar.tsx`의 `userId` prop을 optional로 바꿔 컴포넌트 한 곳에 정책을 응축한다. 호출 지점 10곳 중 실제 결함 두 군데(`NotificationInbox`의 `userId` 누락, `Sidebar UserPanel`의 빈 문자열 fallback)와 명시화 한 곳(`ParticipantsPanel` 주석)만 패치한다.

**Tech Stack:** TypeScript, React 19, Vitest, Tailwind, Next.js 15.

**Spec:** `docs/superpowers/specs/2026-04-30-avatar-color-consistency-design.md`

---

## Task 1: 브랜치 생성

**Files:** 없음

- [ ] **Step 1: 작업 브랜치 생성**

```bash
git checkout main && git pull
git checkout -b feature/avatar-color-policy
```

Expected: `Switched to a new branch 'feature/avatar-color-policy'`

---

## Task 2: `getAvatarColor` 유닛 테스트 작성 (TDD)

**Files:**
- Create: `apps/web/src/lib/__tests__/avatar-color.test.ts`

- [ ] **Step 1: 실패 테스트 작성**

```ts
// apps/web/src/lib/__tests__/avatar-color.test.ts
import { describe, it, expect } from 'vitest';
import { getAvatarColor, getAvatarInitial } from '@/lib/avatar-color';

describe('getAvatarColor', () => {
  it('returns bg-zinc-600 for empty string', () => {
    expect(getAvatarColor('')).toBe('bg-zinc-600');
  });

  it('returns bg-zinc-600 for null', () => {
    expect(getAvatarColor(null)).toBe('bg-zinc-600');
  });

  it('returns bg-zinc-600 for undefined', () => {
    expect(getAvatarColor(undefined)).toBe('bg-zinc-600');
  });

  it('returns the same color for the same userId (deterministic)', () => {
    const id = 'cuid_user_abc123';
    expect(getAvatarColor(id)).toBe(getAvatarColor(id));
  });

  it('returns a non-fallback color for non-empty userId', () => {
    expect(getAvatarColor('cuid_user_abc123')).not.toBe('bg-zinc-600');
    expect(getAvatarColor('a')).not.toBe('bg-zinc-600');
  });

  it('distributes across the palette (not all colors collide)', () => {
    const ids = Array.from({ length: 50 }, (_, i) => `user_${i}`);
    const colors = new Set(ids.map(getAvatarColor));
    expect(colors.size).toBeGreaterThanOrEqual(5);
  });
});

describe('getAvatarInitial', () => {
  it('returns uppercased first character', () => {
    expect(getAvatarInitial('jaehun')).toBe('J');
    expect(getAvatarInitial('ALICE')).toBe('A');
  });

  it('returns empty string for empty name', () => {
    expect(getAvatarInitial('')).toBe('');
  });
});
```

- [ ] **Step 2: 테스트 실패 확인**

Run: `cd apps/web && pnpm test -- avatar-color`
Expected: `getAvatarColor` falsy 케이스 3개 FAIL — 현재 빈 문자열은 hash=0 → `bg-red-600` 반환.

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/lib/__tests__/avatar-color.test.ts
git commit -m "test(web): avatar-color falsy fallback + determinism 테스트 추가"
```

---

## Task 3: `getAvatarColor` 구현 — falsy fallback

**Files:**
- Modify: `apps/web/src/lib/avatar-color.ts`

- [ ] **Step 1: lib 수정**

`apps/web/src/lib/avatar-color.ts` 전체를 다음으로 교체:

```ts
// 정책: 같은 userId = 어디서나 같은 색. userId 없음 = bg-zinc-600.
// 자세한 내용: docs/superpowers/specs/2026-04-30-avatar-color-consistency-design.md
const FALLBACK_COLOR = 'bg-zinc-600';
const AVATAR_COLORS = [
  'bg-red-600',
  'bg-orange-600',
  'bg-amber-600',
  'bg-emerald-600',
  'bg-teal-600',
  'bg-cyan-600',
  'bg-blue-600',
  'bg-violet-600',
  'bg-purple-600',
  'bg-pink-600',
  'bg-rose-600',
  'bg-indigo-600',
] as const;

export function getAvatarColor(userId: string | null | undefined): string {
  if (!userId) return FALLBACK_COLOR;
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = ((hash << 5) - hash + userId.charCodeAt(i)) | 0;
  }
  const index = Math.abs(hash) % AVATAR_COLORS.length;
  return AVATAR_COLORS[index]!;
}

export function getAvatarInitial(name: string): string {
  return name.charAt(0).toUpperCase();
}
```

- [ ] **Step 2: 테스트 통과 확인**

Run: `cd apps/web && pnpm test -- avatar-color`
Expected: 모든 테스트 PASS.

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/lib/avatar-color.ts
git commit -m "feat(web): getAvatarColor falsy 입력에 bg-zinc-600 fallback"
```

---

## Task 4: `Avatar` 컴포넌트 — `userId` optional + JSDoc

**Files:**
- Modify: `apps/web/src/components/ui/Avatar.tsx`

- [ ] **Step 1: Avatar 수정**

`apps/web/src/components/ui/Avatar.tsx` 전체를 다음으로 교체:

```tsx
'use client';

import { useState } from 'react';
import { getAvatarColor, getAvatarInitial } from '@/lib/avatar-color';

interface AvatarProps {
  /** DB User.id. falsy면 bg-zinc-600 회색으로 렌더된다. */
  userId?: string | null;
  name: string;
  avatarUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
  onClick?: (e: React.MouseEvent) => void;
}

const sizeClasses = {
  sm: 'h-7 w-7 text-[10px]',
  md: 'h-10 w-10 text-sm',
  lg: 'h-16 w-16 text-xl',
};

/**
 * 사용자 아바타. 앱 전체에서 사용자 아바타는 반드시 이 컴포넌트로 렌더한다.
 * 색상 정책: 같은 userId = 같은 색, userId 없음 = bg-zinc-600.
 */
export function Avatar({ userId, name, avatarUrl, size = 'md', className = '', onClick }: AvatarProps) {
  const [imgError, setImgError] = useState(false);
  const color = getAvatarColor(userId);
  const initial = getAvatarInitial(name);

  const showImage = avatarUrl && !imgError;

  if (showImage) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        className={`rounded-full object-cover ${sizeClasses[size]} ${onClick ? 'cursor-pointer' : ''} ${className}`}
        onClick={onClick}
        onError={() => setImgError(true)}
      />
    );
  }

  return (
    <div
      className={`flex items-center justify-center rounded-full font-bold text-white ${color} ${sizeClasses[size]} ${onClick ? 'cursor-pointer' : ''} ${className}`}
      onClick={onClick}
    >
      {initial}
    </div>
  );
}
```

- [ ] **Step 2: 타입 체크**

Run: `cd apps/web && pnpm typecheck`
Expected: 타입 에러 0건. (`userId`가 optional이 됐지만 기존 호출부 모두 string 전달 또는 string|undefined를 전달하므로 통과.)

- [ ] **Step 3: 커밋**

```bash
git add apps/web/src/components/ui/Avatar.tsx
git commit -m "refactor(web): Avatar.userId optional + 정책 JSDoc 명시"
```

---

## Task 5: `NotificationInbox` — 누락된 `userId` prop 추가

**Files:**
- Modify: `apps/web/src/features/chat/components/NotificationInbox.tsx`

- [ ] **Step 1: mention 항목에 userId 추가 (157행)**

기존:
```tsx
<Avatar name={m.userName} avatarUrl={m.userAvatarUrl} />
```
변경:
```tsx
<Avatar userId={m.userId} name={m.userName} avatarUrl={m.userAvatarUrl} />
```

mention API (`apps/web/src/app/api/v1/mentions/route.ts:45`)는 이미 `userId: m.user.id`를 응답에 담는다. 타입은 `useThreadReplyNotifications` 또는 동일 hook에서 정의될 가능성이 있는데, 현재 인라인 사용 형태를 확인 후 그대로 prop만 추가한다.

- [ ] **Step 2: 스레드 답글 항목에 userId 추가 (189행)**

기존:
```tsx
<Avatar name={n.replyAuthor.name} avatarUrl={n.replyAuthor.avatarUrl} />
```
변경:
```tsx
<Avatar userId={n.replyAuthor.id} name={n.replyAuthor.name} avatarUrl={n.replyAuthor.avatarUrl} />
```

`useThreadReplyNotifications` 훅(`apps/web/src/features/chat/hooks/useThreadReplyNotifications.ts:17`)에서 `replyAuthor: { id: string; name: string; avatarUrl: string | null }`로 이미 타입이 잡혀 있다.

- [ ] **Step 3: 타입 체크**

Run: `cd apps/web && pnpm typecheck`
Expected: 통과.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/features/chat/components/NotificationInbox.tsx
git commit -m "fix(web): notification inbox 아바타 userId 누락 수정 — 모든 항목 동일색 버그"
```

---

## Task 6: `Sidebar UserPanel` — 빈 문자열 fallback 차단

**Files:**
- Modify: `apps/web/src/components/layout/Sidebar.tsx`

- [ ] **Step 1: UserPanel 본인 아바타 prop 변경**

`apps/web/src/components/layout/Sidebar.tsx:497` 라인:

기존:
```tsx
<AvatarWithStatus userId={userId} name={userName} avatarUrl={resolvedAvatarUrl} status={userStatus} size="sm" showStatus={userStatus !== 'offline'} />
```

변경:
```tsx
<AvatarWithStatus userId={userId || undefined} name={userName} avatarUrl={resolvedAvatarUrl} status={userStatus} size="sm" showStatus={userStatus !== 'offline'} />
```

이로써 `session?.user?.id`가 falsy인 잠깐의 시점에도 빈 문자열이 hash 0(`bg-red-600`)으로 빠지지 않고 회색(`bg-zinc-600`)이 산출된다. 일반적으로는 `isLoading` 분기에서 스켈레톤이 가리지만, race 상황을 구조적으로 차단한다.

- [ ] **Step 2: AvatarWithStatus prop 타입 확인**

`AvatarWithStatus` props는 `userId: string` (required). Avatar에서 optional로 바뀌었으므로 wrapper도 같이 바꿔야 한다.

`apps/web/src/components/ui/AvatarWithStatus.tsx`의 `AvatarWithStatusProps.userId`를 `string | null | undefined`로 변경:

기존:
```tsx
interface AvatarWithStatusProps {
  userId: string;
  ...
}
```
변경:
```tsx
interface AvatarWithStatusProps {
  userId?: string | null;
  ...
}
```

내부 `<Avatar userId={userId} ... />` 호출은 그대로 통과 (Avatar가 optional이므로).

- [ ] **Step 3: 타입 체크**

Run: `cd apps/web && pnpm typecheck`
Expected: 통과.

- [ ] **Step 4: 커밋**

```bash
git add apps/web/src/components/layout/Sidebar.tsx apps/web/src/components/ui/AvatarWithStatus.tsx
git commit -m "fix(web): Sidebar UserPanel 빈 userId race 차단 + AvatarWithStatus userId optional"
```

---

## Task 7: `ParticipantsPanel` — identity == userId 명시 주석

**Files:**
- Modify: `apps/web/src/features/video/components/ParticipantsPanel.tsx`

- [ ] **Step 1: 주석 추가**

`apps/web/src/features/video/components/ParticipantsPanel.tsx:203` 위에 주석 한 줄 추가:

기존:
```tsx
        <Avatar userId={participant.identity} name={participant.name ?? participant.identity} avatarUrl={avatarUrl} size="sm" />
```

변경:
```tsx
        {/* LiveKit identity == DB userId (apps/web/src/app/api/livekit/token/route.ts:37 token 발급 시 보장) */}
        <Avatar userId={participant.identity} name={participant.name ?? participant.identity} avatarUrl={avatarUrl} size="sm" />
```

- [ ] **Step 2: 커밋**

```bash
git add apps/web/src/features/video/components/ParticipantsPanel.tsx
git commit -m "docs(web): ParticipantsPanel — LiveKit identity == userId 보장 주석"
```

---

## Task 8: 정적 검증 (typecheck + lint + test + build)

**Files:** 없음

- [ ] **Step 1: 전체 typecheck**

Run: `cd /Users/simu/Documents/workspace/GitHub/campfire && pnpm -w typecheck`
Expected: 모든 패키지 통과.

- [ ] **Step 2: lint**

Run: `cd /Users/simu/Documents/workspace/GitHub/campfire/apps/web && pnpm lint`
Expected: 에러 0건. (warn은 무시)

- [ ] **Step 3: 유닛 테스트 전체**

Run: `cd /Users/simu/Documents/workspace/GitHub/campfire/apps/web && pnpm test -- avatar-color`
Expected: 모든 avatar-color 테스트 PASS.

- [ ] **Step 4: 빌드**

Run: `cd /Users/simu/Documents/workspace/GitHub/campfire/apps/web && pnpm build`
Expected: 빌드 성공, 에러 0건.

---

## Task 9: 런타임 수동 검증 (dev 서버 + 브라우저)

**Files:** 없음

- [ ] **Step 1: dev 서버 기동**

이미 띄워져 있는지 먼저 확인:
```bash
lsof -nP -iTCP:3000 -sTCP:LISTEN | head -2
```
없으면:
```bash
cd /Users/simu/Documents/workspace/GitHub/campfire/apps/web && pnpm dev
```
백그라운드로 실행.

- [ ] **Step 2: 시드 사용자 또는 기존 프로필 미설정 사용자로 로그인**

브라우저(Chrome DevTools MCP)로 `http://localhost:3000`에 로그인. 프로필 이미지가 없는 사용자 1명을 고정.

- [ ] **Step 3: 5개 영역 아바타 색 비교**

다음 5개 영역의 아바타가 **동일 색**인지 스크린샷으로 확인:
1. 사이드바 하단 본인 패널
2. 채팅 채널 입장 후 본인이 보낸 메시지의 아바타
3. MemberPanel(채널 멤버 목록)에 표시된 본인
4. DM 목록 (다른 미설정 사용자와 DM 시작) — 상대방 아바타가 채널·멤버패널과 같은지
5. 알림함 — 스레드 답글 또는 mention이 있다면 해당 사용자 아바타가 다른 영역과 같은지 (없으면 별도 사용자로 답글을 작성해 알림 생성)

- [ ] **Step 4: NotificationInbox 결함 회귀 확인**

알림함을 열어 두 명 이상의 다른 사용자가 보낸 알림이 **다른 색**으로 표시되는지 확인 (이전 결함은 모두 같은 색이었음).

- [ ] **Step 5: 본인 자리 깜빡임 확인**

브라우저 강제 새로고침(Cmd+Shift+R) 후 사이드바 본인 자리가 빨간색으로 깜빡이지 않는지(스켈레톤 → 정상 색) 확인.

---

## Task 10: PR 생성

**Files:** 없음

- [ ] **Step 1: 푸시 및 PR**

```bash
git push -u origin feature/avatar-color-policy
gh pr create --title "feat(web): 아바타 색상 일관성 정책 — userId hash + zinc-600 fallback" --body "$(cat <<'EOF'
## Summary
- `getAvatarColor`에 falsy 입력 → `bg-zinc-600` fallback 추가
- `Avatar`/`AvatarWithStatus`의 `userId` prop을 optional로 변경하고 정책 JSDoc 명시
- `NotificationInbox` 두 곳에서 누락된 `userId` prop 추가 — 알림함 모든 항목이 동일 색으로 표시되던 결함 수정
- `Sidebar UserPanel` 빈 문자열 fallback 차단 — 본인 자리 빨간색 깜빡임 race 차단
- `ParticipantsPanel`에 LiveKit identity == DB userId 보장 주석

Spec: `docs/superpowers/specs/2026-04-30-avatar-color-consistency-design.md`

## Test plan
- [ ] `pnpm test -- avatar-color` PASS (falsy fallback + determinism)
- [ ] `pnpm typecheck` PASS
- [ ] `pnpm lint` PASS
- [ ] `pnpm build` PASS
- [ ] 런타임: 프로필 미설정 사용자 1명을 골라 사이드바 본인/채팅/MemberPanel/DM/알림함 5개 영역에서 동일 색 확인
- [ ] 런타임: 알림함의 서로 다른 사용자 알림이 서로 다른 색으로 표시되는지 확인

🤖 Generated with [Claude Code](https://claude.com/claude-code)
EOF
)"
```

- [ ] **Step 2: PR URL을 결과 보고에 포함**

PR이 만들어지면 URL을 보존해 사용자 보고에 사용.

- [ ] **Step 3: WORKLOG 갱신**

`WORKLOG.md`에 세션 요약 추가 — Tier 2이므로 자체 머지 가능하지만, 사용자가 본인 시나리오로 검증할 수 있도록 PR 상태 그대로 보고하고 머지는 사용자 확인 후 결정.
