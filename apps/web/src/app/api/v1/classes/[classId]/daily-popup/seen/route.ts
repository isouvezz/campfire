import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { toKSTDate } from '@/lib/kst-date';

export const POST = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const today = toKSTDate(new Date()); // 'YYYY-MM-DD'
  await prisma.dailyPopupView.upsert({
    where: { userId_classId: { userId: session.user.id, classId } },
    update: { lastSeenDate: new Date(`${today}T00:00:00Z`) },
    create: { userId: session.user.id, classId, lastSeenDate: new Date(`${today}T00:00:00Z`) },
  });
  return new NextResponse(null, { status: 204 });
});
