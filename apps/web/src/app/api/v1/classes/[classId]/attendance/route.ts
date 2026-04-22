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

  // enrollment 확인
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });

  if (!enrollment && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const records = await prisma.attendance.findMany({
    where: { classId },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { joinedAt: 'desc' },
    take: 100,
  });

  const data = records.map((r) => ({
    id: r.id,
    userId: r.user.id,
    userName: r.user.name,
    joinedAt: r.joinedAt.toISOString(),
    leftAt: r.leftAt?.toISOString() ?? null,
    duration: r.duration,
  }));

  return NextResponse.json({ data });
});
