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

  await prisma.enrollment.delete({ where: { id: memberId } });

  await logAudit({ userId: session.user.id, action: 'MEMBER_REMOVE', target: classId, details: { memberId } });

  return NextResponse.json({ data: { success: true } });
});
