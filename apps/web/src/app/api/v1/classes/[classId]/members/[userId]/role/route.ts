import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { RoleSchema, getAssignableRoles, type ClassRole } from '@campfire/shared';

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

    const body = (await req.json().catch(() => ({}))) as { role?: unknown };
    const parsed = RoleSchema.safeParse(body.role);
    if (!parsed.success) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_ERROR', message: '유효한 역할이 아닙니다' } },
        { status: 400 },
      );
    }
    const newRole: ClassRole = parsed.data;

    const target = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId, classId } },
    });
    if (!target) {
      return NextResponse.json(
        { error: { code: 'NOT_FOUND', message: '대상 enrollment 없음' } },
        { status: 404 },
      );
    }

    const actor = isAdmin
      ? null
      : await prisma.enrollment.findUnique({
          where: { userId_classId: { userId: session.user.id, classId } },
        });

    const assignable = getAssignableRoles({
      isAdmin,
      actorRole: actor?.role,
      targetRole: target.role,
      isSelf: userId === session.user.id,
    });
    if (!assignable.includes(newRole)) {
      return NextResponse.json(
        { error: { code: 'FORBIDDEN', message: '이 역할로 변경할 권한이 없습니다' } },
        { status: 403 },
      );
    }

    const updated = await prisma.enrollment.update({
      where: { userId_classId: { userId, classId } },
      data: { role: newRole },
    });

    return NextResponse.json({
      data: { enrollment: { userId, classId, role: updated.role } },
    });
  },
);
