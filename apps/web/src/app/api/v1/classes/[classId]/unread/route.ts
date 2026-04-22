import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  const channels = await prisma.channel.findMany({
    where: { classId }, take: 50,
    select: { id: true },
  });

  const channelIds = channels.map((c) => c.id);

  if (channelIds.length === 0) {
    return NextResponse.json({ data: [] });
  }

  const readStates = await prisma.channelReadState.findMany({
    where: { userId: session.user.id, channelId: { in: channelIds } },
  });

  const readMap = new Map(readStates.map((rs) => [rs.channelId, rs.lastReadMessageId]));

  const unreadCounts = await Promise.all(
    channelIds.map(async (channelId) => {
      const lastReadId = readMap.get(channelId);
      let count: number;

      if (lastReadId) {
        const lastReadMsg = await prisma.message.findUnique({
          where: { id: lastReadId },
          select: { createdAt: true },
        });
        if (lastReadMsg) {
          count = await prisma.message.count({
            where: { channelId, deletedAt: null, createdAt: { gt: lastReadMsg.createdAt } },
          });
        } else {
          count = await prisma.message.count({ where: { channelId, deletedAt: null } });
        }
      } else {
        count = await prisma.message.count({ where: { channelId, deletedAt: null } });
      }

      return { channelId, unreadCount: count };
    }),
  );

  return NextResponse.json({ data: unreadCounts });
});
