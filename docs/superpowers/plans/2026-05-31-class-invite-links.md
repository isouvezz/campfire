# 클래스 초대 링크 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 운영자(MANAGER/ADMIN)가 역할·만료를 지정한 재사용 초대 링크를 생성·복사하고, 받은 사람이 `/join/<token>`에서 (기존 로그인/SSO/신규가입) 클래스에 합류한다.

**Architecture:** `ClassInvitation`(불투명 랜덤 토큰, 만료+revoke) 모델을 추가하고, 클래스 단위 CRUD API + 공개 검증/수락 API + `/join` 랜딩 + 멤버탭 UI를 만든다. 수락 시 bcrypt 해싱·`issueSessionCookie`·Enrollment·`getAssignableRoles` 등 auth/SSO 자산을 재사용한다.

**Tech Stack:** Next.js 14 App Router / TS strict, Prisma(PostgreSQL), bcryptjs, NextAuth JWT 쿠키, Vitest + Testing Library, Zod(RoleSchema).

**Spec:** `docs/superpowers/specs/2026-05-31-class-invite-links-design.md`

> ⚠️ **Review Gate:** Task 1은 Prisma 마이그레이션(CONSTITUTION 1.2)을 포함한다. 파일 생성 + `prisma generate`까지만; **운영 DB 적용은 오너 승인 후**. 단위 테스트는 prisma mock이라 미적용으로도 통과한다.

---

## File Structure

- `prisma/schema.prisma` — `ClassInvitation` 모델 + `User.invitations`/`Class.invitations` 관계 (Modify)
- `prisma/migrations/<ts>_add_class_invitations/migration.sql` — 오프라인 생성, 미적용 (Create)
- `packages/shared/src/contracts/index.ts` — `ClassInvitationDto` + `MAX_INVITE_DAYS` (Modify)
- `apps/web/src/lib/auth-password.ts` — `hashPassword` 추가 (Modify)
- `apps/web/src/lib/invite-token.ts` — 토큰 생성 + 사용가능 판정(순수) (Create) + test
- `apps/web/src/app/api/v1/classes/[classId]/invitations/route.ts` — POST(생성)/GET(목록) (Create) + test
- `apps/web/src/app/api/v1/classes/[classId]/invitations/[invitationId]/route.ts` — DELETE(폐기) (Create) + test
- `apps/web/src/app/api/v1/invitations/[token]/route.ts` — GET(공개 검증) (Create) + test
- `apps/web/src/app/api/v1/invitations/[token]/accept/route.ts` — POST(등록/가입) (Create) + test
- `apps/web/src/app/join/[token]/page.tsx` — 랜딩 (Create)
- `apps/web/src/components/ui/ClassSettingsModal/tabs/MembersTab*.tsx` 또는 멤버탭 — 초대 섹션 (Modify; 정확 위치는 Task 9에서 확인)

---

## Task 1: Prisma `ClassInvitation` 모델 + 마이그레이션 (Review Gate)

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/<ts>_add_class_invitations/migration.sql`

- [ ] **Step 1: 모델 추가.** `prisma/schema.prisma`에 새 모델 추가(파일 끝 또는 Class 인근):

```prisma
model ClassInvitation {
  id          String    @id @default(uuid())
  classId     String    @map("class_id")
  role        ClassRole
  token       String    @unique
  createdById String    @map("created_by_id")
  expiresAt   DateTime  @map("expires_at")
  revokedAt   DateTime? @map("revoked_at")
  usedCount   Int       @default(0) @map("used_count")
  createdAt   DateTime  @default(now()) @map("created_at")
  class       Class     @relation(fields: [classId], references: [id], onDelete: Cascade)
  createdBy   User      @relation("UserCreatedInvitations", fields: [createdById], references: [id])

  @@index([classId])
  @@map("class_invitations")
}
```

- [ ] **Step 2: 관계 필드 추가.** `model User { ... }`의 relations 영역(예: `enrollments Enrollment[]` 줄 아래)에 추가:

```prisma
  createdInvitations  ClassInvitation[] @relation("UserCreatedInvitations")
```

`model Class { ... }`의 relations 영역(`enrollments Enrollment[]` 줄 아래)에 추가:

```prisma
  invitations       ClassInvitation[]
```

- [ ] **Step 3: 클라이언트 재생성.** Run: `pnpm db:generate` → "Generated Prisma Client", 에러 없음.

- [ ] **Step 4: 오프라인 마이그레이션 생성.** 테이블명은 `@@map("class_invitations")`. 기존 마이그레이션 최신 prefix보다 큰 timestamp로 디렉터리 생성:

```bash
cd /Users/simu/Documents/GitHub/campfire/.claude/worktrees/feat+class-invite-links
DIR="prisma/migrations/20260531000000_add_class_invitations"
mkdir -p "$DIR"
cat > "$DIR/migration.sql" <<'SQL'
-- CreateTable
CREATE TABLE "class_invitations" (
    "id" TEXT NOT NULL,
    "class_id" TEXT NOT NULL,
    "role" "ClassRole" NOT NULL,
    "token" TEXT NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),
    "used_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "class_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "class_invitations_token_key" ON "class_invitations"("token");
CREATE INDEX "class_invitations_class_id_idx" ON "class_invitations"("class_id");

-- AddForeignKey
ALTER TABLE "class_invitations" ADD CONSTRAINT "class_invitations_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "class_invitations" ADD CONSTRAINT "class_invitations_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
SQL
```
확인: `grep -ri "ALTER TABLE \"classes\"" prisma/migrations | head` 로 테이블명 `classes`·`users`가 맞는지 대조. 다르면 실제 매핑명으로 교체.

- [ ] **Step 5: 적용 금지.** `migrate deploy`/`db push` 실행하지 않는다.

- [ ] **Step 6: 커밋(컨트롤러).** (서브에이전트는 커밋하지 말 것 — 컨트롤러가 절대경로로 add+commit)

---

## Task 2: 공유 타입 + 상수

**Files:**
- Modify: `packages/shared/src/contracts/index.ts`

- [ ] **Step 1: 타입/상수 추가.** 파일 끝에 추가(이미 import된 `ClassRole`이 있으면 재사용; 없으면 `role: string`):

```ts
/** 초대 링크 최대 유효기간(일). 공개 join 링크라 무기한 금지. */
export const MAX_INVITE_DAYS = 365;

export interface ClassInvitationDto {
  id: string;
  classId: string;
  role: 'INSTRUCTOR' | 'ASSISTANT' | 'MANAGER' | 'MENTOR' | 'STUDENT';
  url: string;
  expiresAt: string;
  createdAt: string;
  usedCount: number;
}
```

- [ ] **Step 2: 빌드 확인.** Run: `pnpm --filter @campfire/shared exec tsc --noEmit` → 에러 없음(없으면 web typecheck로 대체).
- [ ] **Step 3: 커밋(컨트롤러).**

---

## Task 3: 토큰 유틸 `invite-token.ts` (TDD)

**Files:**
- Create: `apps/web/src/lib/invite-token.ts`
- Test: `apps/web/src/lib/invite-token.test.ts`

- [ ] **Step 1: 실패 테스트.** `invite-token.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { generateInviteToken, isInvitationUsable } from './invite-token';

describe('generateInviteToken', () => {
  it('URL-safe 랜덤 문자열 생성(충분한 길이, 매번 다름)', () => {
    const a = generateInviteToken();
    const b = generateInviteToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(32);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/); // base64url
  });
});

describe('isInvitationUsable', () => {
  const now = new Date('2026-05-31T00:00:00Z');
  it('미폐기 + 미만료 → true', () => {
    expect(isInvitationUsable({ revokedAt: null, expiresAt: new Date('2026-06-30T00:00:00Z') }, now)).toBe(true);
  });
  it('폐기됨 → false', () => {
    expect(isInvitationUsable({ revokedAt: new Date('2026-05-30T00:00:00Z'), expiresAt: new Date('2026-06-30T00:00:00Z') }, now)).toBe(false);
  });
  it('만료됨 → false', () => {
    expect(isInvitationUsable({ revokedAt: null, expiresAt: new Date('2026-05-30T00:00:00Z') }, now)).toBe(false);
  });
});
```

- [ ] **Step 2: 실패 확인.** Run: `pnpm --filter @campfire/web exec vitest run src/lib/invite-token.test.ts` → FAIL(import 없음).

- [ ] **Step 3: 구현.** `invite-token.ts`:

```ts
import { randomBytes } from 'crypto';

/** 추측 불가한 불투명 초대 토큰(base64url, 32바이트). */
export function generateInviteToken(): string {
  return randomBytes(32).toString('base64url');
}

/** 초대가 현재 사용 가능한지 — 미폐기 + 미만료. */
export function isInvitationUsable(
  inv: { revokedAt: Date | null; expiresAt: Date },
  now: Date = new Date(),
): boolean {
  if (inv.revokedAt) return false;
  if (inv.expiresAt.getTime() <= now.getTime()) return false;
  return true;
}
```

- [ ] **Step 4: 통과 확인.** Run: `pnpm --filter @campfire/web exec vitest run src/lib/invite-token.test.ts` → PASS.
- [ ] **Step 5: 커밋(컨트롤러).**

---

## Task 4: `hashPassword` 추가 (TDD)

**Files:**
- Modify: `apps/web/src/lib/auth-password.ts`
- Test: `apps/web/src/lib/auth-password.test.ts`

- [ ] **Step 1: 실패 테스트.** `auth-password.test.ts`에 추가:

```ts
import { hashPassword, verifyPassword } from './auth-password';

describe('hashPassword', () => {
  it('해시 후 verifyPassword로 검증된다', async () => {
    const hash = await hashPassword('s3cret-pw');
    expect(hash).toMatch(/^\$2[aby]\$/); // bcrypt 포맷
    expect(await verifyPassword('s3cret-pw', hash)).toBe(true);
    expect(await verifyPassword('wrong', hash)).toBe(false);
  });
});
```
(파일 상단에 `hashPassword`가 import 목록에 포함되도록 기존 import 라인 수정.)

- [ ] **Step 2: 실패 확인.** Run: `pnpm --filter @campfire/web exec vitest run src/lib/auth-password.test.ts` → FAIL(hashPassword 없음).

- [ ] **Step 3: 구현.** `auth-password.ts` 상단 import에 `hash` 추가하고 함수 추가:

```ts
import { compare, hash } from 'bcryptjs';
```
파일 끝에:
```ts
/** 비밀번호를 bcrypt로 해싱(cost 10). 회원가입·비번설정 경로에서 사용. */
export async function hashPassword(password: string): Promise<string> {
  return hash(password, 10);
}
```

- [ ] **Step 4: 통과 확인.** Run: `pnpm --filter @campfire/web exec vitest run src/lib/auth-password.test.ts` → PASS.
- [ ] **Step 5: 커밋(컨트롤러).**

---

## Task 5: 초대 생성/목록 API (TDD)

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/invitations/route.ts`
- Test: `apps/web/src/app/api/v1/classes/[classId]/invitations/__tests__/route.test.ts`

권한 패턴은 `apps/web/src/app/api/v1/classes/[classId]/members/route.ts`를 따른다.

- [ ] **Step 1: 실패 테스트.** `__tests__/route.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findUnique: vi.fn() },
    classInvitation: { create: vi.fn(), findMany: vi.fn() },
  },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { POST, GET } from '../route';

function req(body: unknown): Request {
  return new Request('http://x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}
const ctx = { params: Promise.resolve({ classId: 'c1' }) };
const future = new Date(Date.now() + 7 * 86400_000).toISOString();

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
  mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'MANAGER' });
  mockPrisma.classInvitation.create.mockResolvedValue({ id: 'inv1', classId: 'c1', role: 'STUDENT', token: 'tok', expiresAt: new Date(future), createdAt: new Date(), usedCount: 0 });
});

it('MANAGER가 STUDENT 초대 생성 → 201 + token/url 반환', async () => {
  const res = await POST(req({ role: 'STUDENT', expiresAt: future }), ctx);
  expect(res.status).toBe(201);
  const json = await res.json();
  expect(json.data.url).toContain('/join/');
  expect(mockPrisma.classInvitation.create).toHaveBeenCalled();
});

it('비ADMIN이 MANAGER 역할 초대 → 403', async () => {
  const res = await POST(req({ role: 'MANAGER', expiresAt: future }), ctx);
  expect(res.status).toBe(403);
});

it('과거 만료일 → 400', async () => {
  const past = new Date(Date.now() - 86400_000).toISOString();
  const res = await POST(req({ role: 'STUDENT', expiresAt: past }), ctx);
  expect(res.status).toBe(400);
});

it('상한(365일) 초과 → 400', async () => {
  const tooFar = new Date(Date.now() + 400 * 86400_000).toISOString();
  const res = await POST(req({ role: 'STUDENT', expiresAt: tooFar }), ctx);
  expect(res.status).toBe(400);
});

it('소속 아님(enrollment 없음) + 비ADMIN → 403', async () => {
  mockPrisma.enrollment.findUnique.mockResolvedValue(null);
  const res = await POST(req({ role: 'STUDENT', expiresAt: future }), ctx);
  expect(res.status).toBe(403);
});
```

- [ ] **Step 2: 실패 확인.** Run: `pnpm --filter @campfire/web exec vitest run "src/app/api/v1/classes/[classId]/invitations/__tests__/route.test.ts"` → FAIL(모듈 없음).

- [ ] **Step 3: 구현.** `route.ts`:

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isManagementRole, getAssignableRoles, RoleSchema, MAX_INVITE_DAYS } from '@campfire/shared';
import { generateInviteToken, isInvitationUsable } from '@/lib/invite-token';
import { env } from '@/lib/env';

async function authorize(classId: string) {
  const session = await auth();
  if (!session?.user) return { error: NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 }) };
  const isAdmin = session.user.role === 'ADMIN';
  let actorRole: string | undefined;
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return { error: NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 }) };
    }
    actorRole = enrollment.role;
  }
  return { session, isAdmin, actorRole };
}

export async function POST(req: Request, { params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  const a = await authorize(classId);
  if (a.error) return a.error;

  const body = (await req.json().catch(() => ({}))) as { role?: unknown; expiresAt?: unknown };
  const parsedRole = RoleSchema.safeParse(body.role);
  if (!parsedRole.success) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'role 잘못됨' } }, { status: 400 });
  }
  const assignable = getAssignableRoles({ isAdmin: a.isAdmin!, actorRole: a.actorRole, targetRole: undefined, isSelf: false });
  if (!assignable.includes(parsedRole.data)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '이 역할로 초대할 권한이 없습니다' } }, { status: 403 });
  }

  if (typeof body.expiresAt !== 'string') {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'expiresAt 필수' } }, { status: 400 });
  }
  const expiresAt = new Date(body.expiresAt);
  const now = Date.now();
  if (isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '만료일은 미래여야 합니다' } }, { status: 400 });
  }
  if (expiresAt.getTime() > now + MAX_INVITE_DAYS * 86400_000) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: `만료일은 최대 ${MAX_INVITE_DAYS}일 이내` } }, { status: 400 });
  }

  const token = generateInviteToken();
  const inv = await prisma.classInvitation.create({
    data: { classId, role: parsedRole.data, token, createdById: a.session!.user.id, expiresAt },
  });

  return NextResponse.json({
    data: {
      id: inv.id, classId: inv.classId, role: inv.role,
      url: `${env.auth.nextauthUrl}/join/${inv.token}`,
      expiresAt: inv.expiresAt.toISOString(), createdAt: inv.createdAt.toISOString(), usedCount: inv.usedCount,
    },
  }, { status: 201 });
}

export async function GET(_req: Request, { params }: { params: Promise<{ classId: string }> }) {
  const { classId } = await params;
  const a = await authorize(classId);
  if (a.error) return a.error;

  const rows = await prisma.classInvitation.findMany({
    where: { classId, revokedAt: null }, orderBy: { createdAt: 'desc' },
  });
  const now = new Date();
  const data = rows
    .filter((r) => isInvitationUsable(r, now))
    .map((r) => ({
      id: r.id, classId: r.classId, role: r.role,
      url: `${env.auth.nextauthUrl}/join/${r.token}`,
      expiresAt: r.expiresAt.toISOString(), createdAt: r.createdAt.toISOString(), usedCount: r.usedCount,
    }));
  return NextResponse.json({ data });
}
```
> `env.auth.nextauthUrl`이 없으면 `env`에서 공개 베이스 URL을 제공하는 필드를 사용한다(`lib/env.ts` 확인 — `nextauthUrl`이 session-cookie에서 쓰임). 테스트에서 `@/lib/env` mock이 필요하면 추가.

- [ ] **Step 4: 통과 확인 + env mock 보정.** Run the test; `@/lib/env` import로 실패하면 테스트 상단에 `vi.mock('@/lib/env', () => ({ env: { auth: { nextauthUrl: 'https://campfire.likelion.net' } } }));` 추가. 5개 통과.
- [ ] **Step 5: 커밋(컨트롤러).**

---

## Task 6: 초대 폐기 API (TDD)

**Files:**
- Create: `apps/web/src/app/api/v1/classes/[classId]/invitations/[invitationId]/route.ts`
- Test: `apps/web/src/app/api/v1/classes/[classId]/invitations/[invitationId]/__tests__/route.test.ts`

- [ ] **Step 1: 실패 테스트.**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: { enrollment: { findUnique: vi.fn() }, classInvitation: { updateMany: vi.fn() } },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { DELETE } from '../route';

const ctx = { params: Promise.resolve({ classId: 'c1', invitationId: 'inv1' }) };
beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
  mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'MANAGER' });
  mockPrisma.classInvitation.updateMany.mockResolvedValue({ count: 1 });
});

it('MANAGER 폐기 → 200, revokedAt set (해당 classId scope)', async () => {
  const res = await DELETE(new Request('http://x', { method: 'DELETE' }), ctx);
  expect(res.status).toBe(200);
  const arg = mockPrisma.classInvitation.updateMany.mock.calls[0][0];
  expect(arg.where).toMatchObject({ id: 'inv1', classId: 'c1' });
  expect(arg.data.revokedAt).toBeInstanceOf(Date);
});

it('비ADMIN 비MANAGER → 403', async () => {
  mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
  const res = await DELETE(new Request('http://x', { method: 'DELETE' }), ctx);
  expect(res.status).toBe(403);
});
```

- [ ] **Step 2: 실패 확인.** Run vitest on that file → FAIL.

- [ ] **Step 3: 구현.**

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';

export async function DELETE(_req: Request, { params }: { params: Promise<{ classId: string; invitationId: string }> }) {
  const { classId, invitationId } = await params;
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId } } });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }
  // classId scope로 제한 — 다른 클래스 초대 폐기 방지.
  await prisma.classInvitation.updateMany({ where: { id: invitationId, classId, revokedAt: null }, data: { revokedAt: new Date() } });
  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 4: 통과 확인.** Run → PASS.
- [ ] **Step 5: 커밋(컨트롤러).**

---

## Task 7: 공개 검증 API `GET /invitations/:token` (TDD)

**Files:**
- Create: `apps/web/src/app/api/v1/invitations/[token]/route.ts`
- Test: `apps/web/src/app/api/v1/invitations/[token]/__tests__/route.test.ts`

- [ ] **Step 1: 실패 테스트.**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockPrisma } = vi.hoisted(() => ({ mockPrisma: { classInvitation: { findUnique: vi.fn() } } }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { GET } from '../route';

const ctx = (token: string) => ({ params: Promise.resolve({ token }) });
const future = new Date(Date.now() + 86400_000);
beforeEach(() => vi.clearAllMocks());

it('유효 토큰 → 200 + className/role', async () => {
  mockPrisma.classInvitation.findUnique.mockResolvedValue({ classId: 'c1', role: 'STUDENT', revokedAt: null, expiresAt: future, class: { name: '백엔드 5기' } });
  const res = await GET(new Request('http://x'), ctx('tok'));
  expect(res.status).toBe(200);
  expect((await res.json()).data).toMatchObject({ classId: 'c1', className: '백엔드 5기', role: 'STUDENT' });
});

it('없는 토큰 → 404', async () => {
  mockPrisma.classInvitation.findUnique.mockResolvedValue(null);
  expect((await GET(new Request('http://x'), ctx('nope'))).status).toBe(404);
});

it('만료 토큰 → 410', async () => {
  mockPrisma.classInvitation.findUnique.mockResolvedValue({ classId: 'c1', role: 'STUDENT', revokedAt: null, expiresAt: new Date(Date.now() - 1000), class: { name: 'x' } });
  expect((await GET(new Request('http://x'), ctx('tok'))).status).toBe(410);
});
```

- [ ] **Step 2: 실패 확인.** Run → FAIL.

- [ ] **Step 3: 구현.**

```ts
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { isInvitationUsable } from '@/lib/invite-token';

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await prisma.classInvitation.findUnique({ where: { token }, include: { class: { select: { name: true } } } });
  if (!inv) return NextResponse.json({ error: { code: 'NOT_FOUND', message: '유효하지 않은 초대입니다' } }, { status: 404 });
  if (!isInvitationUsable(inv)) return NextResponse.json({ error: { code: 'GONE', message: '만료되었거나 비활성화된 초대입니다' } }, { status: 410 });
  return NextResponse.json({ data: { classId: inv.classId, className: inv.class.name, role: inv.role } });
}
```

- [ ] **Step 4: 통과 확인.** Run → PASS.
- [ ] **Step 5: 커밋(컨트롤러).**

---

## Task 8: 수락 API `POST /invitations/:token/accept` (TDD) — 핵심

**Files:**
- Create: `apps/web/src/app/api/v1/invitations/[token]/accept/route.ts`
- Test: `apps/web/src/app/api/v1/invitations/[token]/accept/__tests__/route.test.ts`

- [ ] **Step 1: 실패 테스트.**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma, mockIssue, mockHash } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockIssue: vi.fn(),
  mockHash: vi.fn(),
  mockPrisma: {
    classInvitation: { findUnique: vi.fn(), update: vi.fn() },
    enrollment: { findUnique: vi.fn(), create: vi.fn() },
    user: { findUnique: vi.fn(), create: vi.fn() },
  },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/session-cookie', () => ({ issueSessionCookie: mockIssue }));
vi.mock('@/lib/auth-password', () => ({ hashPassword: mockHash }));
import { POST } from '../route';

const ctx = { params: Promise.resolve({ token: 'tok' }) };
const future = new Date(Date.now() + 86400_000);
function body(b: unknown) { return new Request('http://x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); }

beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.classInvitation.findUnique.mockResolvedValue({ id: 'inv1', classId: 'c1', role: 'STUDENT', revokedAt: null, expiresAt: future, usedCount: 0 });
  mockPrisma.classInvitation.update.mockResolvedValue({});
  mockHash.mockResolvedValue('$2a$10$hash');
});

it('세션 사용자 → Enrollment upsert, 200', async () => {
  mockAuth.mockResolvedValue({ user: { id: 'u1' } });
  mockPrisma.enrollment.findUnique.mockResolvedValue(null);
  mockPrisma.enrollment.create.mockResolvedValue({});
  const res = await POST(body({}), ctx);
  expect(res.status).toBe(200);
  expect(mockPrisma.enrollment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: 'u1', classId: 'c1', role: 'STUDENT' }) }));
});

it('이미 멤버 → no-op, 200(역할 변경 안 함)', async () => {
  mockAuth.mockResolvedValue({ user: { id: 'u1' } });
  mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'MANAGER' });
  const res = await POST(body({}), ctx);
  expect(res.status).toBe(200);
  expect(mockPrisma.enrollment.create).not.toHaveBeenCalled();
});

it('신규 가입 → User+Enrollment 생성 + 세션, 201', async () => {
  mockAuth.mockResolvedValue(null);
  mockPrisma.user.findUnique.mockResolvedValue(null);
  mockPrisma.user.create.mockResolvedValue({ id: 'newu', name: '홍길동', email: 'h@x.com', globalRole: 'USER', sessionVersion: 0 });
  mockPrisma.enrollment.create.mockResolvedValue({});
  const res = await POST(body({ name: '홍길동', email: 'h@x.com', password: 'pw123456' }), ctx);
  expect(res.status).toBe(201);
  expect(mockHash).toHaveBeenCalledWith('pw123456');
  expect(mockIssue).toHaveBeenCalled();
});

it('신규 가입인데 이메일 기존계정 → 409(로그인 유도)', async () => {
  mockAuth.mockResolvedValue(null);
  mockPrisma.user.findUnique.mockResolvedValue({ id: 'existing' });
  const res = await POST(body({ name: '홍', email: 'dup@x.com', password: 'pw123456' }), ctx);
  expect(res.status).toBe(409);
  expect(mockPrisma.user.create).not.toHaveBeenCalled();
});

it('만료 초대 → 410', async () => {
  mockAuth.mockResolvedValue({ user: { id: 'u1' } });
  mockPrisma.classInvitation.findUnique.mockResolvedValue({ id: 'inv1', classId: 'c1', role: 'STUDENT', revokedAt: null, expiresAt: new Date(Date.now() - 1000), usedCount: 0 });
  expect((await POST(body({}), ctx)).status).toBe(410);
});

it('비로그인 + body 없음 → 401(로그인 또는 가입 필요)', async () => {
  mockAuth.mockResolvedValue(null);
  const res = await POST(body({}), ctx);
  expect(res.status).toBe(401);
});
```

- [ ] **Step 2: 실패 확인.** Run → FAIL.

- [ ] **Step 3: 구현.**

```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isInvitationUsable } from '@/lib/invite-token';
import { hashPassword } from '@/lib/auth-password';
import { issueSessionCookie } from '@/lib/session-cookie';

export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await prisma.classInvitation.findUnique({ where: { token } });
  if (!inv) return NextResponse.json({ error: { code: 'NOT_FOUND', message: '유효하지 않은 초대입니다' } }, { status: 404 });
  if (!isInvitationUsable(inv)) return NextResponse.json({ error: { code: 'GONE', message: '만료되었거나 비활성화된 초대입니다' } }, { status: 410 });

  const session = await auth();

  // 1) 로그인 상태 → Enrollment upsert(이미 멤버면 no-op).
  if (session?.user) {
    const existing = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId: inv.classId } } });
    if (!existing) {
      await prisma.enrollment.create({ data: { userId: session.user.id, classId: inv.classId, role: inv.role } });
      await prisma.classInvitation.update({ where: { id: inv.id }, data: { usedCount: { increment: 1 } } });
    }
    return NextResponse.json({ data: { classId: inv.classId, alreadyMember: !!existing } });
  }

  // 2) 비로그인 → 신규 가입(name/email/password 필요).
  const b = (await req.json().catch(() => ({}))) as { name?: unknown; email?: unknown; password?: unknown };
  if (typeof b.name !== 'string' || typeof b.email !== 'string' || typeof b.password !== 'string'
      || b.name.trim().length === 0 || b.name.length > 30 || b.password.length < 8 || !b.email.includes('@')) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: '로그인하거나 이름·이메일·비밀번호(8자+)를 입력하세요' } }, { status: 401 });
  }
  const email = b.email.trim().toLowerCase();
  const dup = await prisma.user.findUnique({ where: { email } });
  if (dup) {
    return NextResponse.json({ error: { code: 'CONFLICT', message: '이미 가입된 이메일입니다. 로그인 후 참여하세요.' } }, { status: 409 });
  }
  const passwordHash = await hashPassword(b.password);
  const user = await prisma.user.create({ data: { name: b.name.trim(), email, passwordHash } });
  await prisma.enrollment.create({ data: { userId: user.id, classId: inv.classId, role: inv.role } });
  await prisma.classInvitation.update({ where: { id: inv.id }, data: { usedCount: { increment: 1 } } });
  await issueSessionCookie({ id: user.id, name: user.name, email: user.email, role: user.globalRole, sessionVersion: user.sessionVersion });
  return NextResponse.json({ data: { classId: inv.classId } }, { status: 201 });
}
```

- [ ] **Step 4: 통과 확인.** Run → 6개 PASS.
- [ ] **Step 5: 커밋(컨트롤러).**

---

## Task 9: `/join/[token]` 랜딩 페이지

**Files:**
- Create: `apps/web/src/app/join/[token]/page.tsx`

- [ ] **Step 1: 페이지 구현.** (클라 컴포넌트. 로그인 페이지 `_lib`의 INPUT/LABEL 토큰 재사용 가능하나, 의존 줄이려 인라인 Tailwind 사용.)

```tsx
'use client';
import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';

interface InviteInfo { classId: string; className: string; role: string }
const ROLE_LABEL: Record<string, string> = { INSTRUCTOR: '강사', ASSISTANT: '조교', MANAGER: '매니저', MENTOR: '멘토', STUDENT: '수강생' };

export default function JoinPage() {
  const router = useRouter();
  const { token } = useParams<{ token: string }>();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [status, setStatus] = useState<'loading' | 'ok' | 'invalid'>('loading');
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`/api/v1/invitations/${token}`).then(async (r) => {
      if (!r.ok) { setStatus('invalid'); return; }
      setInfo((await r.json()).data); setStatus('ok');
    }).catch(() => setStatus('invalid'));
    fetch('/api/v1/users/me').then((r) => setLoggedIn(r.ok)).catch(() => setLoggedIn(false));
  }, [token]);

  async function accept(payload?: { name: string; email: string; password: string }) {
    setBusy(true); setError('');
    try {
      const res = await fetch(`/api/v1/invitations/${token}/accept`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload ?? {}),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) { setError(json?.error?.message ?? '참여에 실패했습니다.'); setBusy(false); return; }
      router.push(`/c/${json.data.classId}/chat`);
    } catch { setError('서버에 연결할 수 없습니다.'); setBusy(false); }
  }

  if (status === 'loading') return <div className="flex min-h-screen items-center justify-center bg-[#1e1f22] text-zinc-400">불러오는 중…</div>;
  if (status === 'invalid') return <div className="flex min-h-screen items-center justify-center bg-[#1e1f22] px-4 text-center text-zinc-300">만료되었거나 유효하지 않은 초대 링크입니다.</div>;

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#1e1f22] px-4">
      <div className="w-full max-w-sm rounded-xl border border-[#202225] bg-[#2c2e35]/90 p-6 shadow-xl">
        <h1 className="text-lg font-bold text-white">{info!.className}</h1>
        <p className="mt-1 text-sm text-zinc-400"><span className="text-orange-400">{ROLE_LABEL[info!.role] ?? info!.role}</span>(으)로 초대되었습니다.</p>

        {error && <div role="alert" className="mt-4 rounded-lg bg-red-950/50 px-3 py-2 text-sm text-red-400">{error}</div>}

        {loggedIn === true ? (
          <button onClick={() => accept()} disabled={busy} className="mt-5 w-full rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-50">
            {busy ? '참여 중…' : '이 클래스에 참여'}
          </button>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); accept({ name, email, password }); }} className="mt-5 space-y-3">
            <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={30} placeholder="이름" className="w-full rounded-lg border border-zinc-700 bg-zinc-800/80 px-3 py-2 text-sm text-white placeholder-zinc-600" />
            <input value={email} onChange={(e) => setEmail(e.target.value)} required type="email" autoComplete="email" placeholder="이메일" className="w-full rounded-lg border border-zinc-700 bg-zinc-800/80 px-3 py-2 text-sm text-white placeholder-zinc-600" />
            <input value={password} onChange={(e) => setPassword(e.target.value)} required type="password" minLength={8} autoComplete="new-password" placeholder="비밀번호(8자 이상)" className="w-full rounded-lg border border-zinc-700 bg-zinc-800/80 px-3 py-2 text-sm text-white placeholder-zinc-600" />
            <button type="submit" disabled={busy} className="w-full rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-50">{busy ? '가입 중…' : '가입하고 참여'}</button>
            <a href={`/login?callbackUrl=${encodeURIComponent(`/join/${token}`)}`} className="block text-center text-xs text-zinc-500 hover:text-zinc-300">이미 계정이 있나요? 로그인 후 참여</a>
          </form>
        )}
      </div>
    </div>
  );
}
```
> `/api/v1/users/me`가 비로그인 시 401을 주는지 확인(로그인 페이지 흐름과 동일). 401이면 `r.ok=false`로 비로그인 처리됨.

- [ ] **Step 2: typecheck + lint.** Run: `pnpm --filter @campfire/web exec tsc --noEmit 2>&1 | grep "join" || echo clean`; eslint on the file. 에러 없음.
- [ ] **Step 3: 커밋(컨트롤러).**

---

## Task 10: 멤버 탭 초대 섹션 UI

**Files:**
- Modify: 클래스 설정 멤버 탭 컴포넌트 (먼저 위치 확인)

- [ ] **Step 1: 멤버 탭 위치 확인.** Run: `ls apps/web/src/components/ui/ClassSettingsModal/tabs/` 및 `grep -rln "members\|멤버" apps/web/src/components/ui/ClassSettingsModal/tabs/`. 멤버 탭 파일을 연다.

- [ ] **Step 2: 초대 섹션 컴포넌트 추가.** 멤버 탭 상단(또는 적절한 위치)에 "초대 링크" 섹션을 추가한다. 권한(canEdit=MANAGER/ADMIN)일 때만 노출. 다음 자족 컴포넌트를 같은 파일 하단 또는 별도 파일 `InviteLinksSection.tsx`로 생성하고 멤버 탭에서 렌더:

```tsx
'use client';
import { useEffect, useState } from 'react';

const ROLES = [
  { v: 'STUDENT', label: '수강생' }, { v: 'MENTOR', label: '멘토' },
  { v: 'ASSISTANT', label: '조교' }, { v: 'INSTRUCTOR', label: '강사' }, { v: 'MANAGER', label: '매니저' },
] as const;

interface Invite { id: string; role: string; url: string; expiresAt: string; createdAt: string; usedCount: number }

export function InviteLinksSection({ classId, assignableRoles }: { classId: string; assignableRoles: string[] }) {
  const [list, setList] = useState<Invite[]>([]);
  const [role, setRole] = useState<string>(assignableRoles[0] ?? 'STUDENT');
  // 기본 만료 7일 후(yyyy-MM-dd)
  const [expiry, setExpiry] = useState(() => new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10));
  const [copied, setCopied] = useState<string | null>(null);
  const [err, setErr] = useState('');

  function reload() {
    fetch(`/api/v1/classes/${classId}/invitations`).then((r) => r.ok ? r.json() : { data: [] }).then((j) => setList(j.data ?? []));
  }
  useEffect(reload, [classId]);

  async function create() {
    setErr('');
    const expiresAt = new Date(`${expiry}T23:59:59`).toISOString();
    const res = await fetch(`/api/v1/classes/${classId}/invitations`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ role, expiresAt }),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok) { setErr(j?.error?.message ?? '생성 실패'); return; }
    reload();
  }
  async function revoke(id: string) {
    await fetch(`/api/v1/classes/${classId}/invitations/${id}`, { method: 'DELETE' });
    reload();
  }
  function copy(url: string, id: string) {
    void navigator.clipboard?.writeText(url); setCopied(id); setTimeout(() => setCopied(null), 1500);
  }
  const roleLabel = (v: string) => ROLES.find((r) => r.v === v)?.label ?? v;

  return (
    <div className="mb-6 rounded-lg border border-zinc-700/50 p-4">
      <h3 className="mb-3 text-sm font-semibold text-zinc-200">초대 링크</h3>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-zinc-400">역할
          <select value={role} onChange={(e) => setRole(e.target.value)} className="mt-1 block rounded bg-[#2c2e35] px-2 py-1.5 text-sm text-white">
            {ROLES.filter((r) => assignableRoles.includes(r.v)).map((r) => <option key={r.v} value={r.v}>{r.label}</option>)}
          </select>
        </label>
        <label className="text-xs text-zinc-400">만료일
          <input type="date" value={expiry} min={new Date(Date.now() + 86400_000).toISOString().slice(0, 10)} onChange={(e) => setExpiry(e.target.value)} className="mt-1 block rounded bg-[#2c2e35] px-2 py-1.5 text-sm text-white" />
        </label>
        <button onClick={create} className="rounded-lg bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-500">링크 만들기</button>
      </div>
      {err && <p className="mt-2 text-xs text-red-400">{err}</p>}
      <ul className="mt-3 space-y-2">
        {list.map((inv) => (
          <li key={inv.id} className="flex items-center gap-2 rounded bg-[#2c2e35] px-3 py-2 text-xs">
            <span className="rounded bg-zinc-700 px-1.5 py-0.5 text-zinc-200">{roleLabel(inv.role)}</span>
            <span className="flex-1 truncate text-zinc-400">{inv.url}</span>
            <span className="text-zinc-600">~{inv.expiresAt.slice(0, 10)}</span>
            <button onClick={() => copy(inv.url, inv.id)} className="rounded bg-zinc-700 px-2 py-1 text-zinc-200 hover:bg-zinc-600">{copied === inv.id ? '복사됨' : '복사'}</button>
            <button onClick={() => revoke(inv.id)} className="rounded px-2 py-1 text-zinc-500 hover:text-red-400">폐기</button>
          </li>
        ))}
        {list.length === 0 && <li className="text-xs text-zinc-600">활성 초대 링크가 없습니다.</li>}
      </ul>
    </div>
  );
}
```

- [ ] **Step 3: 멤버 탭에서 렌더.** 멤버 탭 컴포넌트에서 `canEdit`(MANAGER/ADMIN) 조건으로 `<InviteLinksSection classId={classId} assignableRoles={...} />` 렌더. `assignableRoles`는 현재 사용자 기준 `getAssignableRoles({ isAdmin, actorRole: currentClassRole, targetRole: undefined, isSelf: false })`로 계산해 전달(멤버 탭이 이미 role/admin 정보를 갖고 있으면 재사용; 없으면 STUDENT만 전달하고 서버가 최종 가드).

- [ ] **Step 4: typecheck + lint.** 에러 없음.
- [ ] **Step 5: 커밋(컨트롤러).**

---

## Task 11: 전체 검증

- [ ] **Step 1: prisma generate 후 verify.** Run: `pnpm db:generate` 그리고 `pnpm verify`. lint+typecheck exit 0. test: 신규 invite 테스트 통과, 기존 회귀는 사전 알려진 환경 실패(DB 통합 테스트 등)만 — 이 변경으로 **새로 깨진 테스트 없어야** 한다(실패 파일 목록을 base와 대조).

- [ ] **Step 2: 런타임 체크리스트(오너 환경, 마이그레이션 적용 후).**
  1. 멤버 탭 → 역할·만료 지정 → 링크 생성·복사.
  2. 비ADMIN MANAGER가 "매니저" 역할 옵션이 안 보이는지(assignable) + 서버 403.
  3. 시크릿 창에서 링크 열기 → 가입 폼 → 신규 계정 생성 → 클래스 진입.
  4. 이미 가입된 이메일로 가입 시도 → 409 안내.
  5. 로그인 상태로 링크 열기 → "참여" → 등록.
  6. 폐기한 링크/만료 링크 열기 → 안내 화면.

- [ ] **Step 3: 결과 보고.** `pnpm verify` 결과 + 마이그레이션 미적용(오너 승인 대기) 명시.

---

## Self-Review (작성자 확인 완료)
- **Spec 커버리지**: 모델/마이그레이션(T1) · 타입/상수(T2) · 토큰유틸(T3) · 해싱(T4) · 생성·목록(T5) · 폐기(T6) · 공개검증(T7) · 수락/가입(T8) · 랜딩(T9) · 멤버탭 UI(T10) · 검증(T11). spec 전 항목 대응.
- **Placeholder**: 코드 단계마다 실제 코드. 위치 확인이 필요한 멤버탭(T10 Step1)·env 필드(T5)는 "확인 후 맞춤" 가드 명시.
- **타입 일관성**: `ClassRole`/`RoleSchema`/`getAssignableRoles({isAdmin,actorRole,targetRole,isSelf})`/`issueSessionCookie(SessionUser{id,name,email,role,sessionVersion})`/`hashPassword`/`isInvitationUsable`/`generateInviteToken` 전 Task 일관. `usedCount: {increment:1}`, 응답 `data.classId` 라우팅 일관.
- **Review Gate**: T1 마이그레이션 생성만, 적용은 오너 — spec·plan·DoD 모두 명시.
