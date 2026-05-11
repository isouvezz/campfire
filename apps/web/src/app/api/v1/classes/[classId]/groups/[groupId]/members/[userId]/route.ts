import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canManageGroups } from '@/lib/group-permissions';
import { logAudit } from '@/lib/audit';
import { emitChannelAccessChanged } from '@/lib/socket-emitter';

type Ctx = { params: Promise<{ classId: string; groupId: string; userId: string }> };

/**
 * 그룹 멤버 제거 — 관리 역할(강사·보조강사·매니저) + ADMIN.
 * 멤버가 없으면 200(멱등). audit에 결과 남김.
 */
export const DELETE = withErrorHandler(async (_req: NextRequest, ctx: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId, groupId, userId } = await ctx.params;
  if (!(await canManageGroups(session.user.id, session.user.role, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '강사 또는 관리자만 멤버를 관리할 수 있습니다' } }, { status: 403 });
  }

  const group = await prisma.group.findUnique({ where: { id: groupId }, select: { classId: true } });
  if (!group || group.classId !== classId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Group not found' } }, { status: 404 });
  }

  const result = await prisma.groupMember.deleteMany({ where: { groupId, userId } });

  await logAudit({
    userId: session.user.id,
    action: 'GROUP_MEMBER_REMOVE',
    target: groupId,
    details: { classId, userId, removed: result.count > 0 },
  });

  // 제거된 멤버에게 채널 접근 변경 알림
  try {
    await emitChannelAccessChanged([userId]);
  } catch (err) {
    console.error('[group members DELETE] socket emit failed:', err);
  }

  return NextResponse.json({ data: { removed: result.count } });
});
