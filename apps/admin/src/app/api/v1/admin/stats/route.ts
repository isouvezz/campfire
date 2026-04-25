import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [userCount, classCount, channelCount, messageCount, todayMessages, instructorCount, studentCount] = await Promise.all([
    prisma.user.count({ where: { globalRole: { not: 'BOT' } } }),
    prisma.class.count(),
    prisma.channel.count(),
    prisma.message.count({ where: { deletedAt: null } }),
    prisma.message.count({ where: { deletedAt: null, createdAt: { gte: today } } }),
    prisma.enrollment.count({ where: { role: 'INSTRUCTOR' } }),
    prisma.enrollment.count({ where: { role: 'STUDENT' } }),
  ]);

  return NextResponse.json({
    data: {
      userCount,
      instructorCount,
      studentCount,
      classCount,
      channelCount,
      messageCount,
      todayMessages,
      activeConnections: 0, // TODO: Socket.io gauge from Prometheus
    },
  });
});
