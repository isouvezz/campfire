import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

/**
 * GET /api/v1/users/{userId}
 * 권한: 본인 / 공통 클래스 enrolled / 활성 DM 상대 — 그 외 404 (존재 노출 회피).
 */
export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ userId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { userId } = await params;
  const requesterId = session.user.id;

  let allowed = userId === requesterId;

  if (!allowed) {
    const myClassIds = (await prisma.enrollment.findMany({
      where: { userId: requesterId },
      select: { classId: true },
    })).map((e) => e.classId);

    if (myClassIds.length > 0) {
      const sharedEnrollment = await prisma.enrollment.findFirst({
        where: { userId, classId: { in: myClassIds } },
        select: { id: true },
      });
      if (sharedEnrollment) allowed = true;
    }
  }

  if (!allowed) {
    const dm = await prisma.channel.findFirst({
      where: {
        type: 'DM',
        AND: [
          { members: { some: { userId: requesterId } } },
          { members: { some: { userId } } },
        ],
      },
      select: { id: true },
    });
    if (dm) allowed = true;
  }

  if (!allowed) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'User not found' } }, { status: 404 });
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      avatarUrl: true,
      status: true,
      statusMessage: true,
      statusEmoji: true,
      globalRole: true,
    },
  });

  if (!user) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'User not found' } }, { status: 404 });
  }

  return NextResponse.json({ data: user });
});
