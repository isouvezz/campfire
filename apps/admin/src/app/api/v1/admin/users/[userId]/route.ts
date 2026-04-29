import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';

type RouteContext = { params: Promise<{ userId: string }> };

// 유저 상세 조회
export const GET = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { userId } = await ctx.params;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true, email: true, name: true, globalRole: true,
      avatarUrl: true, createdAt: true,
      isActive: true,
      enrollments: {
        include: { class: { select: { id: true, name: true } } },
      },
    },
  });

  if (!user) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'User not found' } }, { status: 404 });
  }

  return NextResponse.json({
    data: {
      ...user,
      createdAt: user.createdAt.toISOString(),
      enrollments: user.enrollments.map((e) => ({
        id: e.id,
        role: e.role,
        enrolledAt: e.enrolledAt.toISOString(),
        class: e.class,
      })),
    },
  });
});

export const PATCH = withErrorHandler(async (req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { userId } = await ctx.params;
  const body = await req.json() as Record<string, unknown>;

  const data: Record<string, unknown> = {};

  if ('name' in body && typeof body['name'] === 'string') {
    data['name'] = body['name'];
  }

  if ('email' in body && typeof body['email'] === 'string') {
    const email = body['email'].trim().toLowerCase();
    if (email.length === 0 || !email.includes('@')) {
      return NextResponse.json(
        { error: { code: 'BAD_REQUEST', message: '유효한 이메일이 아닙니다' } },
        { status: 400 },
      );
    }
    // 이메일 unique constraint — 다른 유저가 이미 쓰면 충돌
    const existingByEmail = await prisma.user.findUnique({ where: { email } });
    if (existingByEmail && existingByEmail.id !== userId) {
      return NextResponse.json(
        { error: { code: 'CONFLICT', message: '이미 사용 중인 이메일입니다' } },
        { status: 409 },
      );
    }
    data['email'] = email;
  }

  if ('globalRole' in body) {
    const validRoles = ['ADMIN', 'USER', 'BOT'];
    if (validRoles.includes(body['globalRole'] as string)) {
      data['globalRole'] = body['globalRole'];
    }
  }

  if ('isActive' in body && typeof body['isActive'] === 'boolean') {
    data['isActive'] = body['isActive'];
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'No valid fields to update' } },
      { status: 400 },
    );
  }

  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'User not found' } },
      { status: 404 },
    );
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data,
    select: { id: true, email: true, name: true, globalRole: true, isActive: true, updatedAt: true },
  });

  await logAudit({
    userId: session.user.id,
    action: 'user.update',
    target: userId,
    details: { fields: Object.keys(data) },
  });

  return NextResponse.json({ data: updated });
});

export const DELETE = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { userId } = await ctx.params;

  const existing = await prisma.user.findUnique({ where: { id: userId } });
  if (!existing) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'User not found' } },
      { status: 404 },
    );
  }

  if (userId === session.user.id) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'Cannot delete yourself' } },
      { status: 400 },
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.reaction.deleteMany({ where: { userId } });
    await tx.channelReadState.deleteMany({ where: { userId } });
    await tx.voiceParticipant.deleteMany({ where: { userId } });
    await tx.channelMember.deleteMany({ where: { userId } });
    await tx.attendance.deleteMany({ where: { userId } });
    await tx.enrollment.deleteMany({ where: { userId } });
    await tx.message.updateMany({ where: { userId }, data: { deletedAt: new Date(), content: '[deleted user]' } });
    await tx.auditLog.updateMany({ where: { userId }, data: { userId: null } });
    await tx.user.delete({ where: { id: userId } });
  });

  await logAudit({
    userId: session.user.id,
    action: 'user.delete',
    target: userId,
    details: { email: existing.email, name: existing.name },
  });

  return NextResponse.json({ data: { success: true } });
});
