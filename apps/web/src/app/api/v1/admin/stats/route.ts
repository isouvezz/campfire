import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

function isAdmin(role?: string) { return role === 'ADMIN'; }

export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user || !isAdmin(session.user.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const [userCount, classCount, messageCount, channelCount] = await Promise.all([
    prisma.user.count({ where: { globalRole: { not: 'BOT' } } }),
    prisma.class.count(),
    prisma.message.count({ where: { deletedAt: null } }),
    prisma.channel.count(),
  ]);

  // 오늘 메시지 수
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayMessages = await prisma.message.count({
    where: { createdAt: { gte: today }, deletedAt: null },
  });

  return NextResponse.json({
    data: { userCount, classCount, messageCount, channelCount, todayMessages },
  });
});
