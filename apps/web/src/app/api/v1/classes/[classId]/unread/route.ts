import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });

  const isAdmin = session.user.role === 'ADMIN';

  // 요청자가 해당 클래스에 등록되어 있는지 확인
  if (!enrollment && !isAdmin) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }

  const isInstructor = isManagementRole(enrollment?.role);

  const channels = await prisma.channel.findMany({
    where: {
      classId,
      type: { not: 'DM' },
      OR: [
        { isPrivate: false },
        ...(isAdmin || isInstructor
          ? [{ isPrivate: true }]
          : [{ isPrivate: true, members: { some: { userId: session.user.id } } }]),
      ],
    },
    take: 50,
    select: { id: true },
  });

  const channelIds = channels.map((c) => c.id);

  if (channelIds.length === 0) {
    return NextResponse.json({ data: [] });
  }

  const readStates = await prisma.channelReadState.findMany({
    where: { userId: session.user.id, channelId: { in: channelIds } },
    select: { channelId: true, lastReadAt: true },
  });

  const readMap = new Map(readStates.map((rs) => [rs.channelId, rs.lastReadAt]));

  // 채널별 안읽음 수를 병렬로 1회 쿼리씩 (N+1 제거 — lastReadAt 직접 사용)
  const unreadCounts = await Promise.all(
    channelIds.map(async (channelId) => {
      const lastReadAt = readMap.get(channelId);
      let count: number;

      if (lastReadAt) {
        count = await prisma.message.count({
          where: { channelId, deletedAt: null, createdAt: { gt: lastReadAt } },
        });
      } else {
        count = await prisma.message.count({ where: { channelId, deletedAt: null } });
      }

      return { channelId, unreadCount: count };
    }),
  );

  return NextResponse.json({ data: unreadCounts });
});
