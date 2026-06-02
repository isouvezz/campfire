import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { serializePoll } from '@campfire/shared';
import { getEmitter } from '@/lib/socket-emitter';
import { isDmParticipant } from '@/app/api/v1/dm/_lib';

const POLL_INCLUDE = {
  message: { select: { channelId: true, channel: { select: { classId: true, type: true, name: true } } } },
  options: { include: { votes: { select: { userId: true, user: { select: { id: true, name: true } } } } } },
} as const;

export const POST = withErrorHandler(
  async (req: Request, { params }: { params: Promise<{ pollId: string }> }) => {
    const session = await auth();
    if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
    const { pollId } = await params;
    const body = (await req.json().catch(() => ({}))) as { optionId?: unknown };
    const optionId = typeof body.optionId === 'string' ? body.optionId : '';

    const poll = await prisma.poll.findUnique({ where: { id: pollId }, include: POLL_INCLUDE });
    if (!poll) return NextResponse.json({ error: { code: 'NOT_FOUND', message: '투표 없음' } }, { status: 404 });
    if (poll.closedAt) return NextResponse.json({ error: { code: 'CONFLICT', message: '종료된 투표입니다' } }, { status: 409 });
    if (!poll.options.some((o) => o.id === optionId)) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '잘못된 옵션' } }, { status: 400 });
    }
    // DM은 enrollment가 아니라 참가자 여부로 접근 결정(messages 라우트와 동일).
    const ch = poll.message.channel;
    if (ch.type === 'DM') {
      if (!isDmParticipant(ch.name, session.user.id)) {
        return NextResponse.json({ error: { code: 'FORBIDDEN', message: '권한 없음' } }, { status: 403 });
      }
    } else {
      const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId: ch.classId } } });
      if (!enrollment && session.user.role !== 'ADMIN') {
        return NextResponse.json({ error: { code: 'FORBIDDEN', message: '권한 없음' } }, { status: 403 });
      }
    }

    await prisma.pollVote.upsert({
      where: { pollId_userId: { pollId, userId: session.user.id } },
      create: { pollId, optionId, userId: session.user.id },
      update: { optionId },
    });

    const fresh = await prisma.poll.findUnique({ where: { id: pollId }, include: POLL_INCLUDE });
    const dtoForBroadcast = serializePoll({ ...fresh!, createdById: poll.createdById }, null);
    const emitter = await getEmitter();
    emitter.to(`channel:${poll.message.channelId}`).emit('chat:poll:updated', {
      channelId: poll.message.channelId, messageId: poll.messageId, poll: dtoForBroadcast,
    });

    return NextResponse.json({ data: { poll: serializePoll({ ...fresh!, createdById: poll.createdById }, session.user.id) } });
  },
);
