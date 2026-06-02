import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canAccessChannelContent, serializePoll } from '@campfire/shared';
import { isDmParticipant } from '@/app/api/v1/dm/_lib';
import { getEmitter } from '@/lib/socket-emitter';

export const POST = withErrorHandler(
  async (req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
    }
    const { channelId } = await params;
    const body = (await req.json().catch(() => ({}))) as { question?: unknown; options?: unknown };
    const question = typeof body.question === 'string' ? body.question.trim() : '';
    const options = Array.isArray(body.options)
      ? body.options.filter((o): o is string => typeof o === 'string').map((o) => o.trim()).filter(Boolean)
      : [];
    if (!question || question.length > 300 || options.length < 2 || options.length > 10) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '질문과 옵션(2~10개)을 확인하세요' } }, { status: 400 });
    }

    const channel = await prisma.channel.findUnique({ where: { id: channelId }, select: { classId: true, type: true, isPrivate: true, name: true } });
    if (!channel) return NextResponse.json({ error: { code: 'NOT_FOUND', message: '채널 없음' } }, { status: 404 });

    // DM은 enrollment가 아니라 참가자 여부로 접근 결정(messages 라우트와 동일).
    if (channel.type === 'DM') {
      if (!isDmParticipant(channel.name, session.user.id)) {
        return NextResponse.json({ error: { code: 'FORBIDDEN', message: '권한 없음' } }, { status: 403 });
      }
    } else {
      const enrollment = await prisma.enrollment.findUnique({ where: { userId_classId: { userId: session.user.id, classId: channel.classId } } });
      const allowed = enrollment && await canAccessChannelContent({ prisma, channelId, userId: session.user.id, enrollment, userRole: session.user.role });
      if (!allowed) return NextResponse.json({ error: { code: 'FORBIDDEN', message: '권한 없음' } }, { status: 403 });
    }

    const result = await prisma.$transaction(async (tx) => {
      const message = await tx.message.create({ data: { channelId, userId: session.user.id, content: question } });
      const poll = await tx.poll.create({ data: { messageId: message.id, question, createdById: session.user.id } });
      await tx.pollOption.createMany({ data: options.map((text, i) => ({ pollId: poll.id, text, position: i })) });
      return { messageId: message.id, pollId: poll.id, createdAt: message.createdAt };
    });

    const created = await prisma.poll.findUnique({
      where: { id: result.pollId },
      include: { options: { include: { votes: { select: { userId: true, user: { select: { id: true, name: true } } } } } } },
    });
    const pollDto = created ? serializePoll({ ...created, createdById: session.user.id }, session.user.id) : undefined;

    const emitter = await getEmitter();
    emitter.to(`channel:${channelId}`).emit('chat:message:received', {
      id: result.messageId, channelId, userId: session.user.id,
      userName: session.user.name, content: question,
      poll: pollDto, createdAt: result.createdAt.toISOString(),
    });

    return NextResponse.json({ data: { messageId: result.messageId, pollId: result.pollId } }, { status: 201 });
  },
);
