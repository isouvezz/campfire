import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { EditMessageSchema, isManagementRole, scanProfanity } from '@campfire/shared';
import { withErrorHandler } from '@/lib/api-error';
import { notifyProfanity } from '@/lib/moderation/notify-profanity';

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
    include: { channel: { select: { classId: true, type: true, name: true } } },
  });
  if (!message) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Message not found' } }, { status: 404 });
  }

  // 수정은 작성자만 가능. 작성자는 채널 classId enrollment 여부와 무관하게 본인 메시지 수정 가능
  // (DM 채널 classId가 상대 참가자의 클래스일 수 있어, enrollment 검사는 작성자를 잘못 403 처리했음).
  if (message.userId !== session.user.id) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not authorized' } }, { status: 403 });
  }

  const { masked, matches } = scanProfanity(parsed.data.content);

  const updated = await prisma.message.update({
    where: { id: messageId },
    data: { content: masked },
    include: { user: { select: { id: true, name: true, avatarUrl: true } } },
  });

  if (matches.length > 0) {
    notifyProfanity({
      userId: session.user.id,
      authorName: updated.user.name,
      channelName: message.channel.name,
      classId: message.channel.classId,
      channelId: updated.channelId,
      channelType: message.channel.type,
      messageId: updated.id,
      original: parsed.data.content,
      matches,
    });
  }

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

  // 작성자는 enrollment 무관하게 본인 메시지 삭제 가능(DM classId가 상대 클래스일 수 있음).
  // 비-작성자가 삭제하려면 해당 클래스 관리 역할(강사·보조강사·매니저)이어야 함(소켓 핸들러와 동일).
  if (!isOwner && !isPrivileged) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: message.channel.classId } },
    });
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
