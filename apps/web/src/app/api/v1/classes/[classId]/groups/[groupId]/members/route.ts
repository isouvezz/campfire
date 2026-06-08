import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canManageGroups } from '@/lib/group-permissions';
import { logAudit } from '@/lib/audit';
import { emitChannelAccessChanged } from '@/lib/socket-emitter';

type Ctx = { params: Promise<{ classId: string; groupId: string }> };

/**
 * 그룹 멤버 list — 클래스 enrolled 또는 ADMIN.
 */
export const GET = withErrorHandler(async (_req: NextRequest, ctx: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId, groupId } = await ctx.params;
  // canViewClass 재사용
  const { canViewClass } = await import('@/lib/group-permissions');
  if (!(await canViewClass(session.user.id, session.user.role, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not authorized' } }, { status: 403 });
  }

  const group = await prisma.group.findUnique({ where: { id: groupId }, select: { classId: true } });
  if (!group || group.classId !== classId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Group not found' } }, { status: 404 });
  }

  const members = await prisma.groupMember.findMany({
    // 탈퇴(비활성) 사용자는 그룹 멤버 명단에서 숨김
    where: { groupId, user: { isActive: true } },
    select: {
      addedAt: true,
      user: { select: { id: true, name: true, email: true } },
    },
    orderBy: { user: { name: 'asc' } },
  });

  return NextResponse.json({
    data: members.map((m) => ({
      userId: m.user.id,
      name: m.user.name,
      email: m.user.email,
      addedAt: m.addedAt.toISOString(),
    })),
  });
});

/**
 * 그룹 멤버 추가 — 관리 역할(강사·보조강사·매니저) + ADMIN.
 * 후보 사용자는 해당 클래스에 enrolled된 사람만. body: { userIds: string[] }
 * 멱등 — 이미 있는 멤버는 무시 (createMany skipDuplicates).
 */
export const POST = withErrorHandler(async (req: NextRequest, ctx: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId, groupId } = await ctx.params;
  if (!(await canManageGroups(session.user.id, session.user.role, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '강사 또는 관리자만 멤버를 관리할 수 있습니다' } }, { status: 403 });
  }

  const group = await prisma.group.findUnique({ where: { id: groupId }, select: { classId: true } });
  if (!group || group.classId !== classId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Group not found' } }, { status: 404 });
  }

  const body = (await req.json()) as { userIds?: string[] };
  const userIds = Array.isArray(body.userIds) ? body.userIds.filter((u) => typeof u === 'string') : [];
  if (userIds.length === 0) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'userIds 배열이 필요합니다' } }, { status: 400 });
  }
  if (userIds.length > 200) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '한 번에 200명을 초과할 수 없습니다' } }, { status: 400 });
  }

  // enrolled 사용자만 멤버로 허용
  const enrolledIds = new Set(
    (await prisma.enrollment.findMany({
      where: { classId, userId: { in: userIds } },
      select: { userId: true },
    })).map((e) => e.userId),
  );
  const validIds = userIds.filter((u) => enrolledIds.has(u));
  const rejectedIds = userIds.filter((u) => !enrolledIds.has(u));

  if (validIds.length === 0) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '클래스에 등록된 사용자만 그룹에 추가할 수 있습니다', details: { rejectedIds } } }, { status: 400 });
  }

  const result = await prisma.groupMember.createMany({
    data: validIds.map((userId) => ({ groupId, userId, addedById: session.user.id })),
    skipDuplicates: true,
  });

  await logAudit({
    userId: session.user.id,
    action: 'GROUP_MEMBER_ADD',
    target: groupId,
    details: { classId, addedCount: result.count, rejectedIds },
  });

  // 추가된 멤버들에게 채널 접근 변경 알림
  try {
    await emitChannelAccessChanged(validIds);
  } catch (err) {
    console.error('[group members POST] socket emit failed:', err);
  }

  return NextResponse.json({ data: { added: result.count, rejectedIds } });
});
