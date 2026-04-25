import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

type RouteContext = { params: Promise<{ userId: string }> };

export const GET = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { userId } = await ctx.params;

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!user) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'User not found' } },
      { status: 404 },
    );
  }

  const now = new Date();
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  const [messageCount7d, messageCount30d, enrollments, attendanceRecords] = await Promise.all([
    prisma.message.count({
      where: { userId, deletedAt: null, createdAt: { gte: sevenDaysAgo } },
    }),
    prisma.message.count({
      where: { userId, deletedAt: null, createdAt: { gte: thirtyDaysAgo } },
    }),
    prisma.enrollment.findMany({
      where: { userId },
      select: {
        id: true,
        role: true,
        enrolledAt: true,
        class: { select: { id: true, name: true, isArchived: true } },
      },
      orderBy: { enrolledAt: 'desc' },
    }),
    prisma.attendance.findMany({
      where: { userId },
      select: {
        id: true,
        classId: true,
        joinedAt: true,
        leftAt: true,
        duration: true,
        class: { select: { name: true } },
      },
      orderBy: { joinedAt: 'desc' },
      take: 50,
    }),
  ]);

  const totalAttendanceSessions = attendanceRecords.length;
  const totalDurationSeconds = attendanceRecords.reduce((sum, a) => sum + (a.duration ?? 0), 0);

  return NextResponse.json({
    data: {
      messages: {
        last7Days: messageCount7d,
        last30Days: messageCount30d,
      },
      enrollments: enrollments.map((e) => ({
        id: e.id,
        role: e.role,
        enrolledAt: e.enrolledAt,
        class: e.class,
      })),
      attendance: {
        totalSessions: totalAttendanceSessions,
        totalDurationSeconds,
        recentSessions: attendanceRecords.map((a) => ({
          id: a.id,
          className: a.class.name,
          classId: a.classId,
          joinedAt: a.joinedAt,
          leftAt: a.leftAt,
          durationSeconds: a.duration,
        })),
      },
    },
  });
});
