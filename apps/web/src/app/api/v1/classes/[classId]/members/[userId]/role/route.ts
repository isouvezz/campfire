import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

const ALLOWED_TARGET_ROLES = new Set(['STUDENT', 'MENTOR']);

export const PATCH = withErrorHandler(
  async (req: Request, { params }: { params: Promise<{ classId: string; userId: string }> }) => {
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
        { error: { code: 'BAD_REQUEST', message: '자기 자신의 역할은 변경할 수 없습니다' } },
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
    if (isManagementRole(target.role)) {
      return NextResponse.json(
        { error: { code: 'FORBIDDEN', message: '관리권한 역할은 어드민 페이지에서 관리하세요' } },
        { status: 403 },
      );
    }

    const body = (await req.json().catch(() => ({}))) as { role?: unknown };
    const newRole = typeof body.role === 'string' ? body.role : '';
    if (!ALLOWED_TARGET_ROLES.has(newRole)) {
      return NextResponse.json(
        { error: { code: 'BAD_REQUEST', message: '역할은 STUDENT or MENTOR' } },
        { status: 400 },
      );
    }

    const updated = await prisma.enrollment.update({
      where: { userId_classId: { userId, classId } },
      data: { role: newRole as 'STUDENT' | 'MENTOR' },
    });

    return NextResponse.json({
      data: { enrollment: { userId, classId, role: updated.role } },
    });
  },
);
