import { NextRequest, NextResponse } from 'next/server';
import { kstStartOfToday, messageCountWhere } from '@campfire/shared';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

type RouteContext = { params: Promise<{ classId: string }> };

export const GET = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { classId } = await ctx.params;

  // Get channel IDs for this class
  const channels = await prisma.channel.findMany({
    where: { classId },
    select: { id: true },
  });

  const channelIds = channels.map(c => c.id);
  const todayStart = kstStartOfToday();

  const [messageCount, todayMessages] = await Promise.all([
    prisma.message.count({ where: messageCountWhere({ channelId: { in: channelIds } }) }),
    prisma.message.count({ where: messageCountWhere({ channelId: { in: channelIds }, createdAt: { gte: todayStart } }) }),
  ]);

  return NextResponse.json({
    data: { messageCount, todayMessages },
  });
});
