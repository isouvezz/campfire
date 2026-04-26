import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';

type RouteContext = { params: Promise<{ classId: string }> };

// 클래스 상세 조회
export const GET = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { classId } = await ctx.params;

  const cls = await prisma.class.findUnique({
    where: { id: classId },
    include: {
      channels: { orderBy: { position: 'asc' }, select: { id: true, name: true, type: true, createdAt: true } },
      enrollments: {
        include: { user: { select: { id: true, name: true, email: true } } },
        orderBy: [{ role: 'asc' }, { enrolledAt: 'asc' }],
      },
    },
  });

  if (!cls) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Class not found' } }, { status: 404 });
  }

  return NextResponse.json({
    data: {
      id: cls.id,
      name: cls.name,
      description: cls.description,
      isArchived: (cls as Record<string, unknown>)['isArchived'] ?? false,
      createdAt: cls.createdAt.toISOString(),
      channels: cls.channels,
      enrollments: cls.enrollments.map((e) => ({
        id: e.id,
        role: e.role,
        enrolledAt: e.enrolledAt.toISOString(),
        user: e.user,
      })),
    },
  });
});

export const PATCH = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { classId } = await ctx.params;
  const body = await _req.json() as Record<string, unknown>;

  const allowedFields = ['name', 'description', 'isArchived'] as const;
  const data: Record<string, unknown> = {};
  for (const field of allowedFields) {
    if (field in body) {
      data[field] = body[field];
    }
  }

  if (Object.keys(data).length === 0) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'No valid fields to update' } },
      { status: 400 },
    );
  }

  const existing = await prisma.class.findUnique({ where: { id: classId } });
  if (!existing) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'Class not found' } },
      { status: 404 },
    );
  }

  const updated = await prisma.class.update({ where: { id: classId }, data });

  await logAudit({
    userId: session.user.id,
    action: 'class.update',
    target: classId,
    details: { fields: Object.keys(data) },
  });

  return NextResponse.json({ data: updated });
});

export const DELETE = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { classId } = await ctx.params;

  const existing = await prisma.class.findUnique({ where: { id: classId } });
  if (!existing) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: 'Class not found' } },
      { status: 404 },
    );
  }

  // Cascade delete: enrollments, channels (and their messages, attachments, reactions, read states, voice participants, channel members), attendance
  await prisma.$transaction(async (tx) => {
    const channels = await tx.channel.findMany({ where: { classId }, select: { id: true } });
    const channelIds = channels.map((c) => c.id);

    if (channelIds.length > 0) {
      const messages = await tx.message.findMany({
        where: { channelId: { in: channelIds } },
        select: { id: true },
      });
      const messageIds = messages.map((m) => m.id);

      if (messageIds.length > 0) {
        await tx.attachment.deleteMany({ where: { messageId: { in: messageIds } } });
        await tx.reaction.deleteMany({ where: { messageId: { in: messageIds } } });
      }

      await tx.message.deleteMany({ where: { channelId: { in: channelIds } } });
      await tx.channelReadState.deleteMany({ where: { channelId: { in: channelIds } } });
      await tx.voiceParticipant.deleteMany({ where: { channelId: { in: channelIds } } });
      await tx.channelMember.deleteMany({ where: { channelId: { in: channelIds } } });
      await tx.channel.deleteMany({ where: { classId } });
    }

    await tx.enrollment.deleteMany({ where: { classId } });
    await tx.attendance.deleteMany({ where: { classId } });
    await tx.class.delete({ where: { id: classId } });
  });

  await logAudit({
    userId: session.user.id,
    action: 'class.delete',
    target: classId,
    details: { name: existing.name },
  });

  return NextResponse.json({ data: { success: true } });
});
