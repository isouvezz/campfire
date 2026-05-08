import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canManageGroups, isValidGroupSlug } from '@/lib/group-permissions';
import { logAudit } from '@/lib/audit';

type Ctx = { params: Promise<{ classId: string; groupId: string }> };

/**
 * 그룹 수정 (name/slug/description). 관리 역할(강사·보조강사·매니저) + ADMIN.
 */
export const PATCH = withErrorHandler(async (req: NextRequest, ctx: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId, groupId } = await ctx.params;
  if (!(await canManageGroups(session.user.id, session.user.role, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '강사 또는 관리자만 그룹을 수정할 수 있습니다' } }, { status: 403 });
  }

  const group = await prisma.group.findUnique({ where: { id: groupId }, select: { classId: true } });
  if (!group || group.classId !== classId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Group not found in this class' } }, { status: 404 });
  }

  const body = (await req.json()) as { name?: string; slug?: string; description?: string | null };
  const updates: Record<string, unknown> = {};

  if (body.name !== undefined) {
    const name = body.name.trim();
    if (name.length === 0 || name.length > 40) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'name은 1~40자' } }, { status: 400 });
    }
    updates['name'] = name;
  }
  if (body.slug !== undefined) {
    const slug = body.slug.trim().toLowerCase();
    if (!isValidGroupSlug(slug)) {
      return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'slug 형식 오류' } }, { status: 400 });
    }
    const conflict = await prisma.group.findUnique({ where: { classId_slug: { classId, slug } } });
    if (conflict && conflict.id !== groupId) {
      return NextResponse.json({ error: { code: 'CONFLICT', message: '같은 슬러그의 그룹이 이미 있습니다' } }, { status: 409 });
    }
    updates['slug'] = slug;
  }
  if (body.description !== undefined) {
    updates['description'] = body.description?.trim() || null;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '변경할 필드가 없습니다' } }, { status: 400 });
  }

  const updated = await prisma.group.update({
    where: { id: groupId },
    data: updates,
    select: { id: true, name: true, slug: true, description: true, _count: { select: { members: true } } },
  });

  await logAudit({
    userId: session.user.id,
    action: 'GROUP_UPDATE',
    target: groupId,
    details: { classId, updates },
  });

  return NextResponse.json({
    data: {
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      description: updated.description,
      memberCount: updated._count.members,
    },
  });
});

/**
 * 그룹 삭제 (cascade로 GroupMember 함께). 관리 역할(강사·보조강사·매니저) + ADMIN.
 * 메시지의 그룹 mention은 그대로 두고 클라이언트가 '삭제된 그룹' 칩으로 표시.
 */
export const DELETE = withErrorHandler(async (_req: NextRequest, ctx: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId, groupId } = await ctx.params;
  if (!(await canManageGroups(session.user.id, session.user.role, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '강사 또는 관리자만 그룹을 삭제할 수 있습니다' } }, { status: 403 });
  }

  const group = await prisma.group.findUnique({ where: { id: groupId }, select: { classId: true, name: true, slug: true } });
  if (!group || group.classId !== classId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Group not found in this class' } }, { status: 404 });
  }

  await prisma.group.delete({ where: { id: groupId } });

  await logAudit({
    userId: session.user.id,
    action: 'GROUP_DELETE',
    target: groupId,
    details: { classId, name: group.name, slug: group.slug },
  });

  return NextResponse.json({ data: { success: true } });
});
