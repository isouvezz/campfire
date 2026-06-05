import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canManageChannelMeta } from '@/lib/permissions/channel-access';
import { isManagementRole } from '@campfire/shared';
import { emitChannelAccessChanged } from '@/lib/socket-emitter';

export const DELETE = withErrorHandler(async (
  _req: Request, { params }: { params: Promise<{ channelId: string; groupId: string }> },
) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { channelId, groupId } = await params;

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { id: true, classId: true },
  });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    select: { role: true },
  });
  const allowed = await canManageChannelMeta({
    channelId, userId: session.user.id, classId: channel.classId,
    enrollment, userRole: session.user.role,
  });
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot manage groups' } }, { status: 403 });
  }
  // 그룹 ACL '변경'은 관리 역할(MANAGER/ADMIN)로 한 번 더 게이트(members 라우트와 동일).
  if (!isManagementRole(enrollment?.role) && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only managers can manage channel groups' } }, { status: 403 });
  }

  // 제거 전 그룹 멤버 조회 (삭제 후에는 접근 불가)
  const groupMembers = await prisma.groupMember.findMany({
    where: { groupId },
    select: { userId: true },
  });

  await prisma.channelGroup.deleteMany({ where: { channelId, groupId } });

  // 이 그룹으로만 접근하던(직접 채널 멤버 아닌) 사용자의 알림 구독 정리 — 접근 잃은 뒤 ALL 푸시 누출 방지.
  // (다른 그룹/관리 바이패스로 여전히 접근 가능한 사용자도 정리될 수 있으나, 누출보다 안전한 fail-safe.)
  const memberIds = groupMembers.map((m) => m.userId);
  if (memberIds.length > 0) {
    const directMembers = await prisma.channelMember.findMany({
      where: { channelId, userId: { in: memberIds } },
      select: { userId: true },
    });
    const directSet = new Set(directMembers.map((m) => m.userId));
    const lostAccess = memberIds.filter((id) => !directSet.has(id));
    if (lostAccess.length > 0) {
      await prisma.channelNotificationSetting.deleteMany({
        where: { channelId, userId: { in: lostAccess } },
      });
    }
  }

  // 제거된 그룹의 멤버 전체에게 채널 접근 변경 알림
  try {
    await emitChannelAccessChanged(groupMembers.map((m) => m.userId));
  } catch (err) {
    console.error('[channel groups DELETE] socket emit failed:', err);
  }

  return NextResponse.json({ data: { removed: groupId } });
});
