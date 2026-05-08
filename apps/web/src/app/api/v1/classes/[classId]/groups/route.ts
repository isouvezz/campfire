import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canManageGroups, canViewClass, isValidGroupSlug } from '@/lib/group-permissions';
import { logAudit } from '@/lib/audit';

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

  const body = (await req.json()) as { name?: string; slug?: string; description?: string };
  const name = body.name?.trim();
  const slug = body.slug?.trim().toLowerCase();
  const description = body.description?.trim() || null;

  if (!name || name.length === 0 || name.length > 40) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'name은 1~40자' } }, { status: 400 });
  }
  if (!slug || !isValidGroupSlug(slug)) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'slug는 영문 소문자·숫자·하이픈만 (1~40자, 양끝은 영숫자)' } },
      { status: 400 },
    );
  }

  // unique check (classId + slug)
  const existing = await prisma.group.findUnique({
    where: { classId_slug: { classId, slug } },
  });
  if (existing) {
    return NextResponse.json({ error: { code: 'CONFLICT', message: '같은 슬러그의 그룹이 이미 있습니다' } }, { status: 409 });
  }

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
