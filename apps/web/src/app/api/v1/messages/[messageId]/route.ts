import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { EditMessageSchema, isManagementRole } from '@campfire/shared';
import { withErrorHandler } from '@/lib/api-error';

export const PATCH = withErrorHandler(async (req: Request, { params }: { params: Promise<{ messageId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { messageId } = await params;
  const body: unknown = await req.json();
  const parsed = EditMessageSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid input' } }, { status: 400 });
  }

  const message = await prisma.message.findUnique({
    where: { id: messageId, deletedAt: null },
    include: { channel: { select: { classId: true } } },
  });
  if (!message) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Message not found' } }, { status: 404 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: message.channel.classId } },
  });
  if (!enrollment && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  if (message.userId !== session.user.id) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not authorized' } }, { status: 403 });
  }

  const updated = await prisma.message.update({
    where: { id: messageId },
    data: { content: parsed.data.content },
    include: { user: { select: { id: true, name: true, avatarUrl: true } } },
  });

  return NextResponse.json({
    data: {
      id: updated.id,
      channelId: updated.channelId,
      userId: updated.user.id,
      userName: updated.user.name,
      content: updated.content,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    },
  });
});

export const DELETE = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ messageId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { messageId } = await params;

  const message = await prisma.message.findUnique({
    where: { id: messageId, deletedAt: null },
    include: { channel: { select: { classId: true } } },
  });
  if (!message) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Message not found' } }, { status: 404 });
  }

  const isOwner = message.userId === session.user.id;
  let isPrivileged = session.user.role === 'ADMIN';

  // 관리 역할(강사·보조강사·매니저)도 소속 클래스 채널의 메시지 삭제 가능 (소켓 핸들러와 동일)
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: message.channel.classId } },
  });
  if (!enrollment && !isPrivileged) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }
  if (!isOwner && !isPrivileged) {
    if (isManagementRole(enrollment?.role)) isPrivileged = true;
  }

  if (!isOwner && !isPrivileged) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not authorized' } }, { status: 403 });
  }

  await prisma.message.update({
    where: { id: messageId },
    data: { deletedAt: new Date() },
  });

  return NextResponse.json({ data: { ok: true } });
});
