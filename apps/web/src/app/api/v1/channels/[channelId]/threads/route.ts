import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { isDmParticipant } from '@/app/api/v1/dm/_lib';
import { buildThreadList, type ThreadGroup, type ThreadParent } from '@/features/chat/lib/build-thread-list';

const THREAD_LIMIT = 50;

export const GET = withErrorHandler(async (_req: NextRequest, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { channelId } = await params;

  const channel = await prisma.channel.findUnique({ where: { id: channelId }, select: { classId: true, type: true, name: true, isPrivate: true } });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }
  // DM은 enrollment가 아니라 dm:{a}:{b} 참여자 기준으로 접근 판정(다른 쓰레드 라우트와 동일).
  if (channel.type === 'DM') {
    if (!isDmParticipant(channel.name, session.user.id)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a DM participant' } }, { status: 403 });
    }
  } else {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    });
    if (!enrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
    }
    const allowed = await canAccessChannelContent({
      channelId, userId: session.user.id, classId: channel.classId, enrollment, userRole: session.user.role,
    });
    if (!allowed) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No access' } }, { status: 403 });
    }
  }

  const grouped = await prisma.message.groupBy({
    by: ['threadId'],
    where: { channelId, threadId: { not: null }, deletedAt: null },
    _max: { createdAt: true },
    _count: { _all: true },
    orderBy: { _max: { createdAt: 'desc' } },
    take: THREAD_LIMIT,
  });

  const groups: ThreadGroup[] = grouped
    .filter((g) => g.threadId && g._max.createdAt)
    .map((g) => ({ threadId: g.threadId as string, replyCount: g._count._all, lastReplyAt: (g._max.createdAt as Date).toISOString() }));

  const parentRows = groups.length === 0 ? [] : await prisma.message.findMany({
    where: { id: { in: groups.map((g) => g.threadId) }, deletedAt: null },
    select: { id: true, content: true, createdAt: true, user: { select: { id: true, name: true, avatarUrl: true } } },
  });
  const parents: ThreadParent[] = parentRows.map((p) => ({
    id: p.id, content: p.content, createdAt: p.createdAt.toISOString(),
    author: { id: p.user.id, name: p.user.name, avatarUrl: p.user.avatarUrl },
  }));

  return NextResponse.json({ data: { threads: buildThreadList(groups, parents) } });
});
