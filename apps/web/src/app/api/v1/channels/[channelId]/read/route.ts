import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;
  const body = (await req.json()) as { messageId?: string };

  if (!body.messageId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'messageId required' } }, { status: 400 });
  }

  // 채널 접근 권한 확인
  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { classId: true, isPrivate: true, type: true, name: true },
  });

  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  // DM은 이름에 userId 포함 여부로 확인
  if (channel.type === 'DM') {
    if (!channel.name.includes(session.user.id)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a participant' } }, { status: 403 });
    }
  } else {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    });
    if (!enrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
    }

    if (channel.isPrivate && !isManagementRole(enrollment.role) && session.user.role !== 'ADMIN') {
      const member = await prisma.channelMember.findUnique({
        where: { channelId_userId: { channelId, userId: session.user.id } },
      });
      if (!member) {
        return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a member' } }, { status: 403 });
      }
    }
  }

  // messageId가 해당 채널에 존재하는지 검증
  if (body.messageId) {
    const msg = await prisma.message.findFirst({
      where: { id: body.messageId, channelId },
      select: { id: true },
    });
    if (!msg) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid messageId' } }, { status: 400 });
    }
  }

  await prisma.channelReadState.upsert({
    where: { userId_channelId: { userId: session.user.id, channelId } },
    update: { lastReadMessageId: body.messageId, lastReadAt: new Date() },
    create: { userId: session.user.id, channelId, lastReadMessageId: body.messageId },
  });

  return NextResponse.json({ data: { ok: true } });
});
