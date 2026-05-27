import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

export const DELETE = withErrorHandler(
  async (_req: Request, { params }: { params: Promise<{ classId: string; userId: string }> }) => {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json(
        { error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } },
        { status: 401 },
      );
    }

    const { classId, userId } = await params;
    const isAdmin = session.user.role === 'ADMIN';

    if (!isAdmin) {
      const actor = await prisma.enrollment.findUnique({
        where: { userId_classId: { userId: session.user.id, classId } },
      });
      if (!actor || !isManagementRole(actor.role)) {
        return NextResponse.json(
          { error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } },
          { status: 403 },
        );
      }
    }

    if (userId === session.user.id) {
      return NextResponse.json(
        { error: { code: 'BAD_REQUEST', message: '자기 자신은 강퇴할 수 없습니다' } },
        { status: 400 },
      );
    }

    const target = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId, classId } },
    });
    if (!target) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: '대상 enrollment 없음' } },
        { status: 404 },
      );
    }
    // 관리 권한자(매니저)는 어드민 페이지에서만 관리. (강사·보조강사는 일반 멤버로 매니저가 관리 가능 — 2026-05-27)
    if (isManagementRole(target.role)) {
      return NextResponse.json(
        { error: { code: 'FORBIDDEN', message: '매니저는 어드민 페이지에서 관리하세요' } },
        { status: 403 },
      );
    }

    await prisma.enrollment.delete({
      where: { userId_classId: { userId, classId } },
    });

    return new NextResponse(null, { status: 204 });
  },
);
