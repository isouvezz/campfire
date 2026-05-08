# 역할(ClassRole) 체계 5종 확장 + 아이콘 교체 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 클래스 역할을 INSTRUCTOR/TA/STUDENT 3종에서 INSTRUCTOR/ASSISTANT/MANAGER/MENTOR/STUDENT 5종으로 확장. 권한은 관리 3종(강사·보조강사·매니저) 동일 / 일반 2종(멘토·수강생) 동일. 멤버 목록 왕관 아이콘 교체.

**Architecture:** prisma enum 비파괴적 확장 후 데이터 매핑·옛 값 제거 3-step migration. 권한 매핑·라벨·아이콘은 단일 source(`packages/shared/src/role-presentation.ts` + `apps/web/src/lib/role-presentation.tsx`)로 통일. 40+ 파일에서 `INSTRUCTOR || TA` 패턴을 `isManagementRole(role)`로 교체.

**Tech Stack:** Prisma 6.x, PostgreSQL 16, Next.js 14, TypeScript strict, lucide-react.

**Spec:** `docs/superpowers/specs/2026-05-08-roles-rework-design.md` — 모든 task가 spec §3(권한 매트릭스)·§4(단일 source)·§5(영향 파일)을 준수해야 한다.

**Branch:** `feat/roles-rework` (이미 생성, spec commit 됨)

**의존성·순서:** Task 1 → 2 → 3 → 4 → 5 강한 순차. subagent-driven에서 순차 dispatch.

---

## File Structure

### 새로 생성
- `packages/shared/src/role-presentation.ts` — label·order·MANAGEMENT_ROLES·isManagementRole. 서버·클라이언트 공용. lucide-react import 금지 (서버 환경 호환).
- `apps/web/src/lib/role-presentation.tsx` — 아이콘 JSX 매핑 (lucide-react). 클라이언트 전용.
- `apps/web/src/lib/__tests__/group-permissions.test.ts` — 5×4 권한 매트릭스 테스트.
- `apps/web/src/lib/__tests__/role-presentation.test.ts` — isManagementRole/ROLE_ORDER 단위 테스트.
- `prisma/migrations/<timestamp>_class_role_rework/migration.sql` — 3-step migration.

### 수정 — Prisma·DB
- `prisma/schema.prisma` — enum ClassRole 갱신
- `prisma/seed.ts` — TA → ASSISTANT
- `prisma/seed-bulk.ts` — 동일

### 수정 — Shared
- `packages/shared/src/contracts/index.ts` — ClassRole 타입 + 새 5개 노출 (TA 제거)
- `packages/shared/src/index.ts` (있다면) — role-presentation re-export

### 수정 — Web (사용자 화면)
- `apps/web/src/lib/group-permissions.ts` — isManagementRole 사용
- `apps/web/src/features/chat/components/MemberPanel.tsx` — 인라인 const 제거, 단일 source
- `apps/web/src/features/chat/components/ChatPanel.tsx` — role 표시 부분
- `apps/web/src/features/chat/components/MessageList.tsx`
- `apps/web/src/components/ui/UserProfilePopup.tsx`
- `apps/web/src/components/ui/ProfileSettingsModal.tsx`
- `apps/web/src/features/video/components/VideoPanel.tsx`
- `apps/web/src/features/video/components/ParticipantsPanel.tsx`
- `apps/web/src/components/layout/Sidebar.tsx`, `AppShell.tsx`
- `apps/web/src/app/api/v1/classes/[classId]/groups/route.ts` 외 그룹 라우트들
- `apps/web/src/app/api/v1/classes/[classId]/members/route.ts`
- `apps/web/src/app/api/v1/channels/[channelId]/route.ts`
- `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts`
- `apps/web/src/app/api/v1/messages/[messageId]/route.ts`
- `apps/web/src/app/api/v1/messages/[messageId]/thread/route.ts`
- `apps/web/src/app/api/v1/voice/[channelId]/join/route.ts`
- `apps/web/src/app/api/v1/livekit/mute-all/route.ts`
- `apps/web/src/app/api/v1/livekit/participant/_auth.ts`
- `apps/web/src/app/api/v1/search/route.ts`
- `apps/web/src/app/classes/[classId]/groups/page.tsx`
- `apps/web/src/app/api/v1/classes/[classId]/unread/route.ts` (점검만, 변경 없을 가능성)

### 수정 — Admin
- `apps/admin/src/lib/constants.ts` — role enum 정의
- `apps/admin/src/app/users/page.tsx`, `[userId]/page.tsx`
- `apps/admin/src/app/classes/[classId]/page.tsx`
- `apps/admin/src/app/api/v1/admin/classes/[classId]/members/route.ts`
- `apps/admin/src/app/api/v1/admin/classes/[classId]/members/bulk/route.ts`
- `apps/admin/src/app/api/v1/admin/users/[userId]/enrollments/route.ts`
- `apps/admin/src/app/api/v1/admin/users/route.ts`
- `apps/admin/src/app/api/v1/admin/stats/route.ts`
- `apps/admin/src/app/api/v1/admin/classes/route.ts`

### 수정 — API (Socket.io 백엔드)
- `apps/api/src/socket/group-mention-fanout.ts`
- `apps/api/src/socket/chat-handler.ts`

---

## Task 1: prisma schema + migration + seed

**Files:**
- Modify: `prisma/schema.prisma:21-25`
- Create: `prisma/migrations/<timestamp>_class_role_rework/migration.sql`
- Modify: `prisma/seed.ts`
- Modify: `prisma/seed-bulk.ts`

- [ ] **Step 1.1: schema.prisma enum 갱신**

`prisma/schema.prisma:21-25` 부분 교체:

```prisma
enum ClassRole {
  INSTRUCTOR
  ASSISTANT
  MANAGER
  MENTOR
  STUDENT
}
```

- [ ] **Step 1.2: migration 폴더 생성 + SQL 작성**

```bash
TS=$(date -u +%Y%m%d%H%M%S)
mkdir -p prisma/migrations/${TS}_class_role_rework
```

`prisma/migrations/<timestamp>_class_role_rework/migration.sql`:

```sql
-- ClassRole rework: TA -> ASSISTANT (rename via recast),
-- and add ASSISTANT, MANAGER, MENTOR. Remove TA.

-- Step 1: add new values (additive, safe)
ALTER TYPE "ClassRole" ADD VALUE IF NOT EXISTS 'ASSISTANT';
ALTER TYPE "ClassRole" ADD VALUE IF NOT EXISTS 'MANAGER';
ALTER TYPE "ClassRole" ADD VALUE IF NOT EXISTS 'MENTOR';

-- 별도 트랜잭션 분리 필요 (PostgreSQL 제약: ALTER TYPE ADD VALUE는 같은
-- 트랜잭션에서 즉시 사용 불가). prisma migrate가 statement별로 처리.

-- Step 2: data move (existing TA enrollments -> ASSISTANT)
UPDATE "enrollments" SET "role" = 'ASSISTANT' WHERE "role" = 'TA';

-- Step 3: rebuild enum without TA
ALTER TYPE "ClassRole" RENAME TO "ClassRole_old";
CREATE TYPE "ClassRole" AS ENUM ('INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT');
ALTER TABLE "enrollments"
  ALTER COLUMN "role" DROP DEFAULT,
  ALTER COLUMN "role" TYPE "ClassRole" USING "role"::text::"ClassRole";
DROP TYPE "ClassRole_old";
```

> **주의**: `ALTER TYPE ADD VALUE`는 트랜잭션 종료 후에만 즉시 사용 가능. prisma migrate는 statement 단위로 처리하므로 단일 파일 OK. 그래도 step 2의 `UPDATE` 시점에 새 값이 commit되어야 하니 `migration_lock.toml` 영향 없는 일반 schema migration.

- [ ] **Step 1.3: seed.ts·seed-bulk.ts에서 TA 제거**

```bash
# 정확한 위치 grep
cd /Users/simu/Documents/workspace/GitHub/campfire
grep -n "'TA'\|\"TA\"" prisma/seed.ts prisma/seed-bulk.ts
```

각 hit을 `'ASSISTANT'`로 교체. 의도적으로 일부 row를 `MENTOR`나 `MANAGER`로 두려면 seed의 사용자 페르소나에 따라 수동 결정 (subagent가 결정한 분포를 commit 메시지에 명시).

- [ ] **Step 1.4: 로컬 dry-run**

로컬 docker compose의 postgres에 적용:

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
docker compose -f infra/docker/docker-compose.yml up -d postgres
DATABASE_URL=postgresql://campfire:campfire@localhost:5432/campfire pnpm prisma migrate dev --name class_role_rework
```

기대 출력: `Applied migration <timestamp>_class_role_rework`. 에러 시 SQL 수정 후 재시도.

검증:

```bash
docker compose -f infra/docker/docker-compose.yml exec postgres psql -U campfire -d campfire -c "SELECT enum_range(NULL::\"ClassRole\")"
```

기대: `{INSTRUCTOR,ASSISTANT,MANAGER,MENTOR,STUDENT}`

- [ ] **Step 1.5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/*_class_role_rework prisma/seed.ts prisma/seed-bulk.ts
git commit -m "feat(prisma): ClassRole 5종 확장 — TA→ASSISTANT, MANAGER·MENTOR 추가"
```

---

## Task 2: shared role-presentation source

**Files:**
- Create: `packages/shared/src/role-presentation.ts`
- Create: `apps/web/src/lib/role-presentation.tsx`
- Modify: `packages/shared/src/contracts/index.ts`
- Modify: `packages/shared/src/index.ts` (있다면 re-export)

- [ ] **Step 2.1: shared role-presentation 작성**

`packages/shared/src/role-presentation.ts`:

```ts
export type ClassRole = 'INSTRUCTOR' | 'ASSISTANT' | 'MANAGER' | 'MENTOR' | 'STUDENT';

export const ROLE_LABELS: Record<ClassRole, string> = {
  INSTRUCTOR: '강사',
  ASSISTANT: '보조강사',
  MANAGER: '매니저',
  MENTOR: '멘토',
  STUDENT: '수강생',
};

export const ROLE_ORDER: Record<ClassRole, number> = {
  INSTRUCTOR: 0,
  ASSISTANT: 1,
  MANAGER: 2,
  MENTOR: 3,
  STUDENT: 4,
};

export const MANAGEMENT_ROLES = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER'] as const;
export type ManagementRole = typeof MANAGEMENT_ROLES[number];

export function isManagementRole(role: string | undefined | null): boolean {
  if (!role) return false;
  return (MANAGEMENT_ROLES as readonly string[]).includes(role);
}

export function getRoleLabel(role: string | undefined | null): string {
  if (!role) return '';
  return ROLE_LABELS[role as ClassRole] ?? role;
}
```

- [ ] **Step 2.2: web 아이콘 source 작성**

`apps/web/src/lib/role-presentation.tsx`:

```tsx
import type { ReactNode } from 'react';
import { Megaphone, BookMarked, Briefcase, Compass, GraduationCap } from 'lucide-react';
import type { ClassRole } from '@campfire/shared/role-presentation';

export const ROLE_ICONS: Record<ClassRole, ReactNode> = {
  INSTRUCTOR: <Megaphone size={12} className="text-yellow-400" />,
  ASSISTANT: <BookMarked size={12} className="text-cyan-400" />,
  MANAGER: <Briefcase size={12} className="text-blue-400" />,
  MENTOR: <Compass size={12} className="text-green-400" />,
  STUDENT: <GraduationCap size={12} className="text-zinc-500" />,
};

export function getRoleIcon(role: string | undefined | null): ReactNode {
  if (!role || !(role in ROLE_ICONS)) return null;
  return ROLE_ICONS[role as ClassRole];
}
```

> import 경로 `@campfire/shared/role-presentation`은 `packages/shared/package.json`의 exports 필드에 따라 결정. 본 repo의 기존 import 패턴을 grep으로 확인 (`grep -r "@campfire/shared" apps/web/src --include='*.ts' --include='*.tsx' | head -5`)해서 동일 패턴 사용.

- [ ] **Step 2.3: contracts에 ClassRole export**

`packages/shared/src/contracts/index.ts`에 다음 추가 (이미 있으면 갱신):

```ts
export type { ClassRole, ManagementRole } from '../role-presentation';
export { ROLE_LABELS, ROLE_ORDER, MANAGEMENT_ROLES, isManagementRole, getRoleLabel } from '../role-presentation';
```

- [ ] **Step 2.4: typecheck**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
pnpm typecheck
```

기대: 0 에러. shared 빌드 성공 + web에서 import 가능.

- [ ] **Step 2.5: Commit**

```bash
git add packages/shared/src/role-presentation.ts apps/web/src/lib/role-presentation.tsx packages/shared/src/contracts/index.ts packages/shared/src/index.ts 2>/dev/null
git commit -m "feat(shared): role-presentation 단일 source — label·order·icon"
```

---

## Task 3: web 권한 + UI 일괄 적용

**Files:**
- Modify: `apps/web/src/lib/group-permissions.ts`
- Modify: `apps/web/src/features/chat/components/MemberPanel.tsx` (인라인 const 제거)
- Modify: 기타 chat·video·layout 컴포넌트 (role 표시·체크 부분)
- Modify: web API 라우트들 (권한 체크)

- [ ] **Step 3.1: group-permissions.ts 갱신**

`apps/web/src/lib/group-permissions.ts:20` (현재):

```ts
return enrollment.role === 'INSTRUCTOR' || enrollment.role === 'TA';
```

→

```ts
return isManagementRole(enrollment.role);
```

파일 상단에 import 추가:

```ts
import { isManagementRole } from '@campfire/shared/role-presentation';
```

- [ ] **Step 3.2: MemberPanel.tsx 단일 source 적용**

`apps/web/src/features/chat/components/MemberPanel.tsx:30-44` 부분 (현재 인라인 const):

```ts
const ROLE_ORDER: Record<string, number> = { INSTRUCTOR: 0, TA: 1, STUDENT: 2 };
const ROLE_LABELS: Record<string, string> = { INSTRUCTOR: '강사', TA: '조교', STUDENT: '수강생' };
const ROLE_ICONS: Record<string, React.ReactNode> = {
  INSTRUCTOR: <Crown size={12} className="text-yellow-400" />,
  TA: <Shield size={12} className="text-purple-400" />,
  STUDENT: <GraduationCap size={12} className="text-zinc-500" />,
};
```

→ 인라인 const 모두 제거. import 변경:

```tsx
import { ROLE_LABELS, ROLE_ORDER, isManagementRole } from '@campfire/shared/role-presentation';
import { ROLE_ICONS } from '@/lib/role-presentation';
import { MoreVertical, Users as UsersIcon } from 'lucide-react';  // Crown/Shield/GraduationCap 제거
```

`MemberPanel:44`의 `canManage` 체크:

```ts
const canManage = isManagementRole(currentUserRole) || currentUserRole === 'ADMIN';
```

`handleChangeRole`의 새 role 옵션 (역할 변경 메뉴) — 5개 enum 모두 노출:

```tsx
{(['INSTRUCTOR','ASSISTANT','MANAGER','MENTOR','STUDENT'] as const).map((r) => (
  <button key={r} onClick={() => handleChangeRole(actionMenu.userId, r)}>
    {ROLE_LABELS[r]}
  </button>
))}
```

- [ ] **Step 3.3: 기타 web 컴포넌트 일괄 패치**

다음 파일들에서 `INSTRUCTOR || TA` / `'TA'` / `'조교'` / `Crown` / `Shield` 등 검색 후 `isManagementRole` 또는 단일 source로 교체:

```bash
grep -nrE "(INSTRUCTOR.*TA|'TA'|\"TA\"|'조교'|Crown[ ,])" apps/web/src --include='*.ts' --include='*.tsx'
```

각 hit:
- 권한 체크 패턴 (`role === 'INSTRUCTOR' || role === 'TA'`) → `isManagementRole(role)`
- 라벨 표시 (`'조교'`, `'강사'` 인라인) → `ROLE_LABELS[role]`
- 아이콘 (`Crown`/`Shield`/`GraduationCap` 인라인 JSX) → `getRoleIcon(role)`

특히 다음 파일 우선 (spec §5):
- `apps/web/src/features/chat/components/ChatPanel.tsx`
- `apps/web/src/features/chat/components/MessageList.tsx`
- `apps/web/src/components/ui/UserProfilePopup.tsx`
- `apps/web/src/components/ui/ProfileSettingsModal.tsx`
- `apps/web/src/features/video/components/VideoPanel.tsx`
- `apps/web/src/features/video/components/ParticipantsPanel.tsx`
- `apps/web/src/components/layout/Sidebar.tsx`, `AppShell.tsx`
- `apps/web/src/app/classes/[classId]/groups/page.tsx`

- [ ] **Step 3.4: API 라우트 권한 체크 일괄 패치**

다음 파일들에서 `INSTRUCTOR || TA` / `'TA'` 사용을 `isManagementRole` 또는 enum 5개로 확장:

```bash
grep -nrE "(INSTRUCTOR.*TA|'TA'|\"TA\")" apps/web/src/app/api --include='*.ts'
```

각 라우트의 권한 체크 패턴 교체. PATCH (members PATCH 등) 라우트의 Zod 스키마에서 enum validator도 5개로:

```ts
import { z } from 'zod';
const RoleSchema = z.enum(['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT']);
```

특히 다음 라우트:
- `apps/web/src/app/api/v1/classes/[classId]/members/route.ts` (PATCH role 검증)
- `apps/web/src/app/api/v1/classes/[classId]/groups/*` (그룹 관리 권한)
- `apps/web/src/app/api/v1/channels/[channelId]/route.ts` (채널 관리 권한)
- `apps/web/src/app/api/v1/channels/[channelId]/messages/route.ts` (공지 작성 권한)
- `apps/web/src/app/api/v1/messages/[messageId]/route.ts` (메시지 삭제 권한 — 작성자 또는 관리)
- `apps/web/src/app/api/v1/livekit/mute-all/route.ts`
- `apps/web/src/app/api/v1/livekit/participant/_auth.ts`
- `apps/web/src/app/api/v1/voice/[channelId]/join/route.ts`
- `apps/web/src/app/api/v1/search/route.ts`
- `apps/web/src/app/api/v1/messages/[messageId]/thread/route.ts`

`apps/web/src/app/api/v1/classes/[classId]/unread/route.ts`는 grep hit이지만 권한과 무관할 수 있어 점검 후 변경 불필요면 skip.

- [ ] **Step 3.5: typecheck + 로컬 dev 기동 검증**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
pnpm typecheck
pnpm dev > /tmp/dev.log 2>&1 &
sleep 8
tail -20 /tmp/dev.log
curl -s http://localhost:3000/api/health 2>&1 | head -3
kill %1
```

기대: typecheck 0 에러, dev server 정상 기동.

- [ ] **Step 3.6: Commit**

```bash
git add apps/web/src
git commit -m "feat(web): 권한 매핑·라벨·아이콘을 role-presentation 단일 source로 — 5종 적용"
```

---

## Task 4: admin 권한 + UI

**Files:**
- Modify: `apps/admin/src/lib/constants.ts`
- Modify: admin 사용자·클래스·멤버 페이지 + API 라우트들

- [ ] **Step 4.1: admin constants 갱신**

`apps/admin/src/lib/constants.ts`에서 ROLE 관련 정의 search:

```bash
grep -n "INSTRUCTOR\|TA\b\|STUDENT" apps/admin/src/lib/constants.ts
```

기존 정의를 shared source 사용으로 교체:

```ts
import { ROLE_LABELS, ROLE_ORDER, MANAGEMENT_ROLES, isManagementRole } from '@campfire/shared/role-presentation';
export { ROLE_LABELS, ROLE_ORDER, MANAGEMENT_ROLES, isManagementRole };

export const CLASS_ROLES = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT'] as const;
```

만약 admin이 자체 아이콘을 가졌다면 `apps/admin/src/lib/role-presentation.tsx`로 별 파일 만들어 동일 5개 lucide 아이콘 export. 또는 admin이 아이콘 표시 안 하면 생략.

- [ ] **Step 4.2: admin UI 페이지 일괄 패치**

```bash
grep -nrE "(INSTRUCTOR.*TA|'TA'|\"TA\"|'조교')" apps/admin/src --include='*.ts' --include='*.tsx'
```

각 hit를 다음 패턴으로 교체:
- 라벨 인라인 → `ROLE_LABELS[role]`
- 권한 체크 → `isManagementRole(role)` 또는 enum 5개 매핑
- 셀렉트 박스 옵션 → `CLASS_ROLES.map(r => <option value={r}>{ROLE_LABELS[r]}</option>)`

특히 다음 페이지:
- `apps/admin/src/app/users/page.tsx` — 유저 목록·필터에 role 표시
- `apps/admin/src/app/users/[userId]/page.tsx` — 유저 상세 (enrollment role)
- `apps/admin/src/app/classes/[classId]/page.tsx` — 클래스 멤버

- [ ] **Step 4.3: admin API 라우트 — Zod enum 5개로 확장**

```bash
grep -nrE "z\\.enum.*(INSTRUCTOR|TA|STUDENT)" apps/admin/src/app/api --include='*.ts'
```

각 hit의 enum을 다음으로 확장:

```ts
const ClassRoleSchema = z.enum(['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT']);
```

특히:
- `apps/admin/src/app/api/v1/admin/classes/[classId]/members/route.ts` (POST/PATCH)
- `apps/admin/src/app/api/v1/admin/classes/[classId]/members/bulk/route.ts` (CSV import role 매핑)
- `apps/admin/src/app/api/v1/admin/users/[userId]/enrollments/route.ts`
- `apps/admin/src/app/api/v1/admin/users/route.ts` (role aggregate query)
- `apps/admin/src/app/api/v1/admin/stats/route.ts` (role count)
- `apps/admin/src/app/api/v1/admin/classes/route.ts`

bulk import (`/members/bulk/route.ts`)의 CSV header 매핑에 보조강사·매니저·멘토 한국어 라벨도 인식하도록:

```ts
const ROLE_KO_TO_ENUM: Record<string, ClassRole> = {
  '강사': 'INSTRUCTOR',
  '보조강사': 'ASSISTANT',
  '조교': 'ASSISTANT',  // 옛 라벨 호환
  '매니저': 'MANAGER',
  '멘토': 'MENTOR',
  '수강생': 'STUDENT',
};
```

- [ ] **Step 4.4: typecheck + admin 기동 검증**

```bash
pnpm typecheck
pnpm --filter @campfire/admin dev > /tmp/admin.log 2>&1 &
sleep 8
tail -20 /tmp/admin.log
curl -s http://localhost:3002/api/health 2>&1 | head -3
kill %1
```

(admin 포트는 본 repo 설정 따라 다름. dev 스크립트 내부 출력 확인)

- [ ] **Step 4.5: Commit**

```bash
git add apps/admin/src
git commit -m "feat(admin): role 5종 + bulk import 한국어 라벨 매핑"
```

---

## Task 5: API socket 권한 + 테스트 + 운영 검증

**Files:**
- Modify: `apps/api/src/socket/group-mention-fanout.ts`
- Modify: `apps/api/src/socket/chat-handler.ts`
- Create: `apps/web/src/lib/__tests__/group-permissions.test.ts`
- Create: `apps/web/src/lib/__tests__/role-presentation.test.ts`

- [ ] **Step 5.1: socket 핸들러 권한 패치**

```bash
grep -nE "INSTRUCTOR|TA\b|STUDENT" apps/api/src/socket/group-mention-fanout.ts apps/api/src/socket/chat-handler.ts
```

각 hit를 `isManagementRole` 또는 enum 5개 매핑으로 교체. import 추가 (api 패키지의 shared 경로 확인 후):

```ts
import { isManagementRole } from '@campfire/shared/role-presentation';
```

- [ ] **Step 5.2: group-permissions.test.ts 작성**

`apps/web/src/lib/__tests__/group-permissions.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { canManageGroups } from '../group-permissions';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    enrollment: {
      findUnique: vi.fn(),
    },
  },
}));

import { prisma } from '@/lib/prisma';

describe('canManageGroups — 5종 역할 매트릭스', () => {
  const findMock = prisma.enrollment.findUnique as ReturnType<typeof vi.fn>;

  beforeEach(() => {
    findMock.mockReset();
  });

  it.each([
    ['INSTRUCTOR', true],
    ['ASSISTANT', true],
    ['MANAGER', true],
    ['MENTOR', false],
    ['STUDENT', false],
  ])('enrollment role %s → manage=%s', async (role, expected) => {
    findMock.mockResolvedValue({ role });
    const result = await canManageGroups('user1', 'USER', 'class1');
    expect(result).toBe(expected);
  });

  it('globalRole=ADMIN은 enrollment 무관하게 manage=true', async () => {
    findMock.mockResolvedValue(null);
    const result = await canManageGroups('user1', 'ADMIN', 'class1');
    expect(result).toBe(true);
  });

  it('userId 없으면 manage=false', async () => {
    const result = await canManageGroups(undefined, 'USER', 'class1');
    expect(result).toBe(false);
  });

  it('enrollment 없으면 manage=false', async () => {
    findMock.mockResolvedValue(null);
    const result = await canManageGroups('user1', 'USER', 'class1');
    expect(result).toBe(false);
  });
});
```

검증 (테스트 framework 확인):

```bash
grep -E "vitest|jest" apps/web/package.json | head -3
```

vitest이면 위 import 그대로. jest이면 `vi.` → `jest.`, `describe/it/expect`는 jest 전역.

- [ ] **Step 5.3: role-presentation.test.ts 작성**

`apps/web/src/lib/__tests__/role-presentation.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { ROLE_LABELS, ROLE_ORDER, MANAGEMENT_ROLES, isManagementRole, getRoleLabel } from '@campfire/shared/role-presentation';

describe('role-presentation', () => {
  it('5개 역할이 모두 정의됨', () => {
    expect(Object.keys(ROLE_LABELS).sort()).toEqual(['ASSISTANT','INSTRUCTOR','MANAGER','MENTOR','STUDENT']);
    expect(Object.keys(ROLE_ORDER).sort()).toEqual(['ASSISTANT','INSTRUCTOR','MANAGER','MENTOR','STUDENT']);
  });

  it('ROLE_ORDER가 강사부터 수강생까지 0~4', () => {
    expect(ROLE_ORDER.INSTRUCTOR).toBe(0);
    expect(ROLE_ORDER.ASSISTANT).toBe(1);
    expect(ROLE_ORDER.MANAGER).toBe(2);
    expect(ROLE_ORDER.MENTOR).toBe(3);
    expect(ROLE_ORDER.STUDENT).toBe(4);
  });

  it('MANAGEMENT_ROLES = INSTRUCTOR/ASSISTANT/MANAGER 3개', () => {
    expect([...MANAGEMENT_ROLES].sort()).toEqual(['ASSISTANT','INSTRUCTOR','MANAGER']);
  });

  it.each([
    ['INSTRUCTOR', true],
    ['ASSISTANT', true],
    ['MANAGER', true],
    ['MENTOR', false],
    ['STUDENT', false],
    ['', false],
    [undefined, false],
    [null, false],
  ])('isManagementRole(%s) === %s', (role, expected) => {
    expect(isManagementRole(role as string)).toBe(expected);
  });

  it('getRoleLabel 알 수 없는 값은 입력 그대로', () => {
    expect(getRoleLabel('UNKNOWN')).toBe('UNKNOWN');
    expect(getRoleLabel('')).toBe('');
    expect(getRoleLabel(undefined)).toBe('');
  });
});
```

- [ ] **Step 5.4: 모든 테스트·linting 통과 확인**

```bash
cd /Users/simu/Documents/workspace/GitHub/campfire
pnpm test -- --run 2>&1 | tail -20
pnpm lint 2>&1 | tail -10
pnpm typecheck 2>&1 | tail -5
```

기대: 모든 테스트 PASS, lint 0 에러, typecheck 0 에러.

- [ ] **Step 5.5: 운영 DB 추가 백업 (배포 직전)**

```bash
ssh ubuntu@152.70.246.166 'sudo bash /opt/campfire/infra/scripts/backup-to-oci.sh'
```

기대: `[backup-to-oci] 완료` 메시지. OCI Object Storage `campfire-backups` 버킷에 객체 생성.

- [ ] **Step 5.6: PR 생성 + main 머지 + 운영 배포**

```bash
git add apps/api/src apps/web/src/lib/__tests__
git commit -m "feat(api+test): role 5종 socket 권한 + 매트릭스 테스트"
git push -u origin feat/roles-rework
gh pr create --title "feat: 클래스 역할 5종(강사·보조강사·매니저·멘토·수강생) + 아이콘 교체" --body "$(cat docs/superpowers/specs/2026-05-08-roles-rework-design.md | head -40)"
```

CI 통과 확인 후 (사용자 메모리 [Review Gate tiered] — 본 spec은 Tier 1이지만 사용자 명시 승인이라 자체 머지 OK):

```bash
gh pr merge --squash --delete-branch
```

머지 후:

```bash
ssh user@notebook 'cd ~/Documents/workspace/GitHub/campfire && bash infra/deploy.sh'
```

(사용자 노트북에서 직접 또는 사용자에게 위임)

- [ ] **Step 5.7: 운영 검증**

```bash
# enum 확인
ssh ubuntu@152.70.246.166 'docker exec campfire-postgres psql -U campfire -d campfire -c "SELECT enum_range(NULL::\"ClassRole\")"'

# enrollments role 분포
ssh ubuntu@152.70.246.166 'docker exec campfire-postgres psql -U campfire -d campfire -c "SELECT role, count(*) FROM enrollments GROUP BY role ORDER BY role"'
```

기대:
- enum_range = `{INSTRUCTOR,ASSISTANT,MANAGER,MENTOR,STUDENT}` (TA 없음)
- 옛 TA 카운트만큼 ASSISTANT 카운트가 증가

브라우저 검증 (사용자 위임 가능):
- `https://152.70.246.166/admin/users` 접속 → enrollment role 변경 시 5개 옵션 노출
- `https://152.70.246.166/class/<id>` 접속 → 멤버 목록에 새 5개 아이콘 (왕관 사라졌는지)
- 보조강사·매니저 계정으로 채널 개설 시도 → 성공
- 멘토 계정으로 채널 개설 시도 → 403

- [ ] **Step 5.8: 노션 batch 갱신 메모 (즉시 반영 X)**

[feedback_notion_handbook_batch_update] 정책에 따라 노션 즉시 갱신 X. 단순 메모만 누적:

`docs/superpowers/specs/2026-05-08-roles-rework-design.md` 끝에 `## 11. 노션 갱신 영향` 섹션 추가:

```markdown
## 11. 노션 갱신 영향 (batch 갱신 대기)

본 작업으로 노션 핸드북에 영향:
- 페이지 2 "시스템 한눈에": 권한 모델 표 (3종 → 5종)
- 페이지 9 "시스템 설정 키 사전": 영향 없음

사용자 명시 요청 시 일괄 update_page로 반영.
```

- [ ] **Step 5.9: WORKLOG 갱신 + 최종 commit**

`WORKLOG.md`에 session 16-37 항목 추가:

```markdown
## 2026-05-08 (Session 16-37 — 역할 5종 확장 + 아이콘 교체)

### Completed
- ClassRole enum 5종 (INSTRUCTOR/ASSISTANT/MANAGER/MENTOR/STUDENT) 마이그레이션
- 권한 매트릭스: 관리 3종 동일·일반 2종 동일
- 아이콘 단일 source (Megaphone·BookMarked·Briefcase·Compass·GraduationCap)
- 운영 DB 적용 + enrollments TA→ASSISTANT 자동 매핑

### Next
- 노션 핸드북 페이지 2 batch 갱신 대기
```

```bash
git add docs/superpowers/specs/2026-05-08-roles-rework-design.md WORKLOG.md
git commit -m "docs: session 16-37 worklog + 노션 갱신 영향 메모"
git push
```

---

## Self-Review

**Spec coverage:**
- §2 데이터 모델 → Task 1 ✓
- §3 권한 매트릭스 → Task 3 (web 라우트), Task 4 (admin), Task 5 (api socket) ✓
- §4 단일 source → Task 2 ✓
- §5 영향 받는 파일 → Task 1~5 분배 ✓
- §6 마이그레이션 운영 적용 → Task 5.5 백업, 5.6 배포, 5.7 검증 ✓
- §7 테스트 전략 → Task 5.2~5.4 ✓
- §8 Out of scope → 본 plan 범위 외 (의도적 미포함)
- §9 Success criteria 8개 모두 → Task 5.7에서 검증 ✓
- §10 위험·완화 → 각 Task의 typecheck/dry-run 단계 ✓

**Placeholder scan:**
- "TBD"/"TODO" 없음
- 모든 step이 명령어/코드 명시
- import 경로(`@campfire/shared/...`)는 본 repo에서 grep으로 확인 후 일관성 유지하라고 명시 (Task 2.2, 3.1)
- 일부 step("기타 파일 일괄 패치")은 grep + 패턴 교체로 명시 — 정확한 라인은 subagent가 확인 후 수정

**Type consistency:**
- `ClassRole` 타입 — Task 2에서 정의, 이후 Task 3·4·5 모두 동일 import
- `isManagementRole` — Task 2에서 정의, Task 3·4·5에서 일관되게 사용
- `MANAGEMENT_ROLES` 배열 — Task 2에서 정의, admin constants Task 4에서 import 재export
- 5개 enum 순서: 모든 task에서 INSTRUCTOR → ASSISTANT → MANAGER → MENTOR → STUDENT 일관

**갈등 가능 부분:**
- shared의 import 경로(`@campfire/shared/role-presentation` vs `@/shared` 등)는 본 repo의 기존 패턴에 맞춤. subagent가 첫 task에서 확인 후 다른 task에 일관 사용.
- vitest vs jest — Task 5.2에서 첫 확인, 동일 framework로 다른 테스트 작성.

이슈 없음. plan 작성 완료.
