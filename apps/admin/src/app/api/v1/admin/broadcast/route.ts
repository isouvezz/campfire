import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { getEmitter } from '@/lib/socket-emitter';

/**
 * 일괄 공지 — 선택된 클래스의 특정 타입 채널들에 메시지를 한 번에 게시.
 *
 * 계약 (admin/broadcast/page.tsx와 일치):
 *   { message: string, classIds: string[], channelTarget: 'announcement'|'general'|'all' }
 *
 * channelTarget 의미:
 *   announcement → ANNOUNCEMENT 타입 채널만 (#공지 등)
 *   general      → TEXT 타입 채널만 (DM/VOICE/ANNOUNCEMENT 제외)
 *   all          → TEXT + ANNOUNCEMENT (DM/VOICE 제외)
 */
type ChannelTarget = 'announcement' | 'general' | 'all';

const CHANNEL_TYPE_FILTER: Record<ChannelTarget, ('TEXT' | 'ANNOUNCEMENT')[]> = {
  announcement: ['ANNOUNCEMENT'],
  general: ['TEXT'],
  all: ['TEXT', 'ANNOUNCEMENT'],
};

export const POST = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const body = await req.json() as { message?: string; classIds?: string[]; channelTarget?: ChannelTarget };
  const message = body.message?.trim();
  const classIds = body.classIds ?? [];
  const channelTarget = body.channelTarget ?? 'announcement';

  if (!message || message.length === 0) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'message는 필수입니다' } },
      { status: 400 },
    );
  }

  if (message.length > 2000) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'message는 2000자 이내여야 합니다' } },
      { status: 400 },
    );
  }

  if (!Array.isArray(classIds) || classIds.length === 0) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: '대상 클래스를 1개 이상 선택해야 합니다' } },
      { status: 400 },
    );
  }

  const allowedTypes = CHANNEL_TYPE_FILTER[channelTarget];
  if (!allowedTypes) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'channelTarget이 잘못되었습니다' } },
      { status: 400 },
    );
  }

  // 선택된 클래스의 대상 타입 채널들을 한 번에 조회
  const channels = await prisma.channel.findMany({
    where: {
      classId: { in: classIds },
      type: { in: allowedTypes },
    },
    select: { id: true, classId: true, name: true },
  });

  if (channels.length === 0) {
    return NextResponse.json(
      { error: { code: 'NOT_FOUND', message: '대상 채널을 찾을 수 없습니다 (선택한 클래스에 해당 타입 채널이 없음)' } },
      { status: 404 },
    );
  }

  // 보낸 사람 정보 조회 — socket payload 구성용
  const sender = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, avatarUrl: true },
  });

  // 트랜잭션으로 일괄 메시지 생성
  const messages = await prisma.$transaction(
    channels.map((c) =>
      prisma.message.create({
        data: {
          channelId: c.id,
          userId: session.user.id,
          content: message,
        },
        select: { id: true, channelId: true, createdAt: true },
      }),
    ),
  );

  // 실시간 전달 — api의 socket.io 룸으로 이벤트 발행 (redis emitter)
  // 각 채널의 'channel:${channelId}' 룸에 chat:message:received emit
  // → 클라이언트의 useUnreadCounts가 받아서 unread 카운터 증가 (sidebar 표시)
  // → MessageList도 받아서 실시간 렌더 (해당 채널을 보고 있다면)
  try {
    const emitter = await getEmitter();
    for (const m of messages) {
      emitter.to(`channel:${m.channelId}`).emit('chat:message:received', {
        id: m.id,
        channelId: m.channelId,
        userId: sender?.id ?? session.user.id,
        userName: sender?.name ?? '관리자',
        userAvatarUrl: sender?.avatarUrl ?? null,
        userRole: 'ADMIN',
        content: message,
        createdAt: m.createdAt.toISOString(),
      });
    }
  } catch (err) {
    // 실패해도 DB에는 메시지 적재됐으니 다음 새로고침에서 보임 — 치명적이지 않음
    console.error('[broadcast] socket emit failed', err);
  }

  await logAudit({
    userId: session.user.id,
    action: 'broadcast.send',
    details: {
      classIds,
      channelTarget,
      channelCount: channels.length,
      messageCount: messages.length,
      contentPreview: message.slice(0, 100),
    },
  });

  return NextResponse.json({
    data: {
      messages,
      channelCount: channels.length,
      classCount: new Set(channels.map((c) => c.classId)).size,
    },
  }, { status: 201 });
});
