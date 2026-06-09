import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { isDmParticipant } from '@/app/api/v1/dm/_lib';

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

  // DM 참가자 구조적 파싱 (substring includes는 false-positive 위험)
  if (channel.type === 'DM') {
    if (!isDmParticipant(channel.name, session.user.id)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a participant' } }, { status: 403 });
    }
  } else {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    });
    if (!enrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
    }

    const allowed = await canAccessChannelContent({
      channelId, userId: session.user.id, classId: channel.classId,
      enrollment, userRole: session.user.role,
    });
    if (!allowed) {
      return NextResponse.json(
        { error: { code: 'FORBIDDEN', message: 'Not a member' } },
        { status: 403 },
      );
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

  // 채널 읽음 = 해당 채널의 인라인 멘션 알림도 읽음 처리(허브 멘션 목록·뱃지 동기화, 슬랙식).
  // THREAD_REPLY는 제외 — 스레드는 채널 열기가 아니라 스레드 열기로 따로 읽는다.
  await prisma.notification.updateMany({
    where: {
      userId: session.user.id,
      channelId,
      type: { in: ['USER_MENTION', 'GROUP_MENTION'] },
      isRead: false,
    },
    data: { isRead: true },
  });

  return NextResponse.json({ data: { ok: true } });
});
