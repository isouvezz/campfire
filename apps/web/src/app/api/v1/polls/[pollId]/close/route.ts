import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { serializePoll, isManagementRole } from '@campfire/shared';
import { getEmitter } from '@/lib/socket-emitter';

const POLL_INCLUDE = {
  message: { select: { channelId: true, channel: { select: { classId: true } } } },
  options: { include: { votes: { select: { userId: true, user: { select: { id: true, name: true } } } } } },
} as const;

export const POST = withErrorHandler(
  async (_req: Request, { params }: { params: Promise<{ pollId: string }> }) => {
    const session = await auth();
    if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
    const { pollId } = await params;
    const poll = await prisma.poll.findUnique({ where: { id: pollId }, include: POLL_INCLUDE });
    if (!poll) return NextResponse.json({ error: { code: 'NOT_FOUND', message: '투표 없음' } }, { status: 404 });

    const isAdmin = session.user.role === 'ADMIN';
    let canClose = poll.createdById === session.user.id || isAdmin;
    if (!canClose) {
      const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId: poll.message.channel.classId } } });
      canClose = isManagementRole(enrollment?.role);
    }
    if (!canClose) return NextResponse.json({ error: { code: 'FORBIDDEN', message: '권한 없음' } }, { status: 403 });

    const updated = await prisma.poll.update({ where: { id: pollId }, data: { closedAt: new Date() }, include: POLL_INCLUDE });
    const dto = serializePoll({ ...updated, createdById: poll.createdById }, null);
    const emitter = await getEmitter();
    emitter.to(`channel:${poll.message.channelId}`).emit('chat:poll:updated', { channelId: poll.message.channelId, messageId: poll.messageId, poll: dto });

    return NextResponse.json({ data: { poll: dto } });
  },
);
