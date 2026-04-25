import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';

type RouteContext = { params: Promise<{ userId: string }> };

export const POST = withErrorHandler(async (req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { userId } = await ctx.params;
  const body = await req.json() as { classId: string; role?: string };

  if (!body.classId) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'classId is required' } },
      { status: 400 },
    );
  }

  const [user, classExists] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { id: true } }),
    prisma.class.findUnique({ where: { id: body.classId }, select: { id: true } }),
  ]);

  if (!user) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'User not found' } }, { status: 404 });
  }
  if (!classExists) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Class not found' } }, { status: 404 });
  }

  const validRoles = ['INSTRUCTOR', 'TA', 'STUDENT'] as const;
  const role = body.role && validRoles.includes(body.role as typeof validRoles[number])
    ? (body.role as typeof validRoles[number])
    : 'STUDENT';

  const enrollment = await prisma.enrollment.upsert({
    where: { userId_classId: { userId, classId: body.classId } },
    create: { userId, classId: body.classId, role },
    update: { role },
    select: { id: true, userId: true, classId: true, role: true, enrolledAt: true },
  });

  await logAudit({
    userId: session.user.id,
    action: 'user.enrollment.add',
    target: userId,
    details: { classId: body.classId, role },
  });

  return NextResponse.json({ data: enrollment }, { status: 201 });
});

export const DELETE = withErrorHandler(async (req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { userId } = await ctx.params;
  const body = await req.json() as { classId: string };

  if (!body.classId) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'classId is required in body' } },
      { status: 400 },
    );
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId, classId: body.classId } },
  });

  if (!enrollment) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'Enrollment not found' } },
      { status: 404 },
    );
  }

  await prisma.enrollment.delete({
    where: { userId_classId: { userId, classId: body.classId } },
  });

  await logAudit({
    userId: session.user.id,
    action: 'user.enrollment.remove',
    target: userId,
    details: { classId: body.classId },
  });

  return NextResponse.json({ data: { success: true } });
});
