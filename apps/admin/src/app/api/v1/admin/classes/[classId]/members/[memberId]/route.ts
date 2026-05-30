import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { RoleSchema } from '@campfire/shared';

type RouteContext = { params: Promise<{ classId: string; memberId: string }> };

export const PATCH = withErrorHandler(async (req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { classId, memberId } = await ctx.params;
  const { role } = (await req.json()) as { role: string };

  const parsedRole = RoleSchema.safeParse(role);
  if (!parsedRole.success) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'Invalid role (must be one of INSTRUCTOR/ASSISTANT/MANAGER/MENTOR/STUDENT)' } },
      { status: 400 },
    );
  }

  // URL의 classId로 스코프 검증 — 다른 클래스의 enrollment를 id만으로 변경하는 것 방지(스코핑 정확성).
  const existing = await prisma.enrollment.findUnique({ where: { id: memberId }, select: { classId: true } });
  if (!existing || existing.classId !== classId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Member not found in this class' } }, { status: 404 });
  }

  const enrollment = await prisma.enrollment.update({
    where: { id: memberId },
    data: { role: parsedRole.data },
    include: { user: { select: { id: true, name: true, email: true } } },
  });

  await logAudit({ userId: session.user.id, action: 'MEMBER_ROLE_CHANGE', target: classId, details: { memberId, role: parsedRole.data } });

  return NextResponse.json({ data: enrollment });
});

export const DELETE = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { classId, memberId } = await ctx.params;

  // URL의 classId로 스코프 검증 — 다른 클래스의 enrollment를 id만으로 삭제하는 것 방지.
  const existing = await prisma.enrollment.findUnique({ where: { id: memberId }, select: { classId: true } });
  if (!existing || existing.classId !== classId) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Member not found in this class' } }, { status: 404 });
  }

  await prisma.enrollment.delete({ where: { id: memberId } });

  await logAudit({ userId: session.user.id, action: 'MEMBER_REMOVE', target: classId, details: { memberId } });

  return NextResponse.json({ data: { success: true } });
});
