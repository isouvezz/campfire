import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canManageGroups, canViewClass } from '@/lib/group-permissions';
import { logAudit } from '@/lib/audit';
import { slugify } from './_slugify';

/**
 * classId 내 고유 slug 생성. slugify(name) 시도 후 충돌/빈 결과면 `g-<6 hex>` 랜덤 폴백(최대 5회).
 */
async function generateUniqueSlug(name: string, classId: string): Promise<string> {
  const base = slugify(name);
  if (base) {
    const conflict = await prisma.group.findUnique({ where: { classId_slug: { classId, slug: base } } });
    if (!conflict) return base;
  }
  // 랜덤 폴백 — 최대 5회 시도
  for (let i = 0; i < 5; i++) {
    const candidate = `g-${randomBytes(3).toString('hex')}`;
    const conflict = await prisma.group.findUnique({ where: { classId_slug: { classId, slug: candidate } } });
    if (!conflict) return candidate;
  }
  // 극히 희박한 exhaustion — 타임스탬프 suffix 추가
  return `g-${randomBytes(3).toString('hex')}-${Date.now().toString(36).slice(-4)}`;
}

type Ctx = { params: Promise<{ classId: string }> };

/**
 * 클래스 그룹 목록 — 해당 클래스에 enrolled 사용자 또는 ADMIN.
 */
export const GET = withErrorHandler(async (_req: NextRequest, ctx: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await ctx.params;
  if (!(await canViewClass(session.user.id, session.user.role, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not authorized' } }, { status: 403 });
  }

  const groups = await prisma.group.findMany({
    where: { classId },
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      createdAt: true,
      _count: { select: { members: true } },
    },
    orderBy: { name: 'asc' },
  });

  return NextResponse.json({
    data: groups.map((g) => ({
      id: g.id,
      name: g.name,
      slug: g.slug,
      description: g.description,
      memberCount: g._count.members,
      createdAt: g.createdAt.toISOString(),
    })),
  });
});

/**
 * 그룹 생성 — 관리 역할(강사·보조강사·매니저) + ADMIN.
 */
export const POST = withErrorHandler(async (req: NextRequest, ctx: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await ctx.params;
  if (!(await canManageGroups(session.user.id, session.user.role, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '강사 또는 관리자만 그룹을 생성할 수 있습니다' } }, { status: 403 });
  }

  const body = (await req.json()) as { name?: string; description?: string };
  const name = body.name?.trim();
  const description = body.description?.trim() || null;

  if (!name || name.length === 0 || name.length > 40) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'name은 1~40자' } }, { status: 400 });
  }

  // slug는 서버 자동 생성 — 레거시 @@slug 매칭 안정성 보존 + 한글 이름 지원.
  const slug = await generateUniqueSlug(name, classId);

  const created = await prisma.group.create({
    data: { classId, name, slug, description, createdById: session.user.id },
    select: { id: true, name: true, slug: true, description: true, createdAt: true },
  });

  await logAudit({
    userId: session.user.id,
    action: 'GROUP_CREATE',
    target: created.id,
    details: { classId, name, slug },
  });

  return NextResponse.json({
    data: {
      id: created.id,
      name: created.name,
      slug: created.slug,
      description: created.description,
      memberCount: 0,
      createdAt: created.createdAt.toISOString(),
    },
  }, { status: 201 });
});
