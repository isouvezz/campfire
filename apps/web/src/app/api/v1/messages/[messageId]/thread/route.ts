import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { computeThreadReplyRecipients } from '@/lib/notification-recipients';
import { getEmitter } from '@/lib/socket-emitter';
import { isManagementRole } from '@campfire/shared';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { isDmParticipant } from '@/app/api/v1/dm/_lib';

// 스레드 메시지 목록 조회
export const GET = withErrorHandler(async (req: NextRequest, { params }: { params: Promise<{ messageId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { messageId } = await params;
  const searchParams = req.nextUrl.searchParams;
  const cursor = searchParams.get('cursor') ?? undefined;
  const limit = Math.min(Math.max(parseInt(searchParams.get('limit') ?? '50', 10) || 50, 1), 100);

  // 부모 메시지 확인
  const parent = await prisma.message.findUnique({
    where: { id: messageId, deletedAt: null },
    select: { channelId: true, channel: { select: { classId: true, isPrivate: true } } },
  });

  if (!parent) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Message not found' } }, { status: 404 });
  }

  // enrollment 확인
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: parent.channel.classId } },
  });

  if (!enrollment && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  if (parent.channel.isPrivate && !isManagementRole(enrollment?.role) && session.user.role !== 'ADMIN') {
    const member = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId: parent.channelId, userId: session.user.id } },
    });
    if (!member) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a member' } }, { status: 403 });
    }
  }

  const replies = await prisma.message.findMany({
    where: { threadId: messageId, deletedAt: null },
    orderBy: { createdAt: 'asc' },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: { user: { select: { id: true, name: true, avatarUrl: true } } },
  });

  const hasMore = replies.length > limit;
  const items = hasMore ? replies.slice(0, limit) : replies;

  // 답글 수
  const replyCount = await prisma.message.count({
    where: { threadId: messageId, deletedAt: null },
  });

  return NextResponse.json({
    data: items.map((m) => ({
      id: m.id,
      channelId: m.channelId,
      threadId: m.threadId,
      userId: m.user.id,
      userName: m.user.name,
      userAvatarUrl: m.user.avatarUrl,
      content: m.content,
      createdAt: m.createdAt.toISOString(),
      updatedAt: m.updatedAt.toISOString(),
    })),
    meta: {
      replyCount,
      pagination: {
        nextCursor: hasMore && items.length > 0 ? items[items.length - 1]!.id : null,
        hasMore,
      },
    },
  });
});

// 스레드에 답글 작성
export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ messageId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { messageId } = await params;
  const body = (await req.json()) as { content?: string };

  if (!body.content || body.content.length === 0 || body.content.length > 2000) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Content must be 1-2000 characters' } }, { status: 400 });
  }

  // 부모 메시지 확인 (알림 payload용 user.name까지 한 번에 fetch — 라인 144 재 fetch 제거)
  const parent = await prisma.message.findUnique({
    where: { id: messageId, deletedAt: null },
    select: { channelId: true, id: true, user: { select: { name: true } } },
  });

  if (!parent) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Parent message not found' } }, { status: 404 });
  }

  // 채널 접근 권한 확인 — DM/private 채널 비참가자가 thread reply 로 침투 가능했음.
  const channel = await prisma.channel.findUnique({
    where: { id: parent.channelId },
    select: { classId: true, type: true, name: true, isPrivate: true, allowManagerBypass: true },
  });

  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  let enrollment: { role: 'STUDENT' | 'MENTOR' | 'ASSISTANT' | 'INSTRUCTOR' | 'MANAGER' } | null = null;
  if (channel.type === 'DM') {
    if (!isDmParticipant(channel.name, session.user.id)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a DM participant' } }, { status: 403 });
    }
  } else {
    enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
      select: { role: true },
    });
    if (!enrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
    }
    const allowed = await canAccessChannelContent({
      channelId: parent.channelId,
      userId: session.user.id,
      classId: channel.classId,
      enrollment,
      userRole: session.user.role,
      channel: { isPrivate: channel.isPrivate, allowManagerBypass: channel.allowManagerBypass },
    });
    if (!allowed) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a member of this private channel' } }, { status: 403 });
    }
  }

  const reply = await prisma.message.create({
    data: {
      channelId: parent.channelId,
      userId: session.user.id,
      threadId: parent.id,
      content: body.content,
    },
    include: { user: { select: { id: true, name: true, avatarUrl: true } } },
  });

  // 스레드 답글 알림 처리 (비동기, 실패해도 응답에 영향 없음)
  void (async () => {
    try {
      const recipients = await computeThreadReplyRecipients(parent.id, session.user.id, parent.channelId);
      if (recipients.length === 0) return;

      const notifications = await prisma.$transaction(
        recipients.map((userId) =>
          prisma.notification.create({
            data: {
              userId,
              type: 'THREAD_REPLY',
              messageId: reply.id,
              channelId: reply.channelId,
              classId: channel.classId ?? null,
            },
          }),
        ),
      );

      const emitter = await getEmitter();
      const replyPreview = reply.content.slice(0, 80);

      for (const notification of notifications) {
        const payload = {
          notificationId: notification.id,
          messageId: reply.id,
          parentMessageId: parent.id,
          channelId: reply.channelId,
          classId: channel.classId ?? null,
          parentAuthorName: parent.user.name,
          replyAuthor: {
            id: session.user.id,
            name: session.user.name ?? '',
            avatarUrl: reply.user.avatarUrl ?? null,
          },
          replyPreview,
          createdAt: reply.createdAt.toISOString(),
        };
        emitter.to(`user:${notification.userId}`).emit('chat:thread:reply', payload);
      }
    } catch (err) {
      console.error('[thread-reply-notification]', err);
    }
  })();

  return NextResponse.json({
    data: {
      id: reply.id,
      channelId: reply.channelId,
      threadId: reply.threadId,
      userId: reply.user.id,
      userName: reply.user.name,
      userAvatarUrl: reply.user.avatarUrl,
      content: reply.content,
      createdAt: reply.createdAt.toISOString(),
      updatedAt: reply.updatedAt.toISOString(),
    },
  }, { status: 201 });
});
