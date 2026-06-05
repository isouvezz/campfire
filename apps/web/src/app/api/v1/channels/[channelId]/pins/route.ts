import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { isDmParticipant } from '@/app/api/v1/dm/_lib';
import { buildClassRoleMap, serializeMessageAuthor } from '@/lib/message-author';

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;

  // enrollment 확인
  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { classId: true, isPrivate: true, type: true, name: true },
  });

  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  // DM은 클래스 enrollment가 아니라 참가자 여부로 접근 결정(messages 라우트와 동일 이유).
  if (channel.type === 'DM') {
    if (!isDmParticipant(channel.name, session.user.id)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a participant' } }, { status: 403 });
    }
  } else {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    });

    if (!enrollment && session.user.role !== 'ADMIN') {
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

  const pins = await prisma.message.findMany({
    where: { channelId, deletedAt: null, pinnedAt: { not: null } },
    orderBy: { pinnedAt: 'desc' },
    include: { user: { select: { id: true, name: true, avatarUrl: true, globalRole: true } } },
  });

  // 작성자 클래스 역할 — 공유 단일 출처(다른 메시지 엔드포인트와 동일하게 userRole 포함).
  const roleMap = await buildClassRoleMap(channel.classId, [...new Set(pins.map((m) => m.user.id))]);

  const data = pins.map((m) => ({
    id: m.id,
    channelId: m.channelId,
    ...serializeMessageAuthor(m.user, roleMap),
    content: m.content,
    createdAt: m.createdAt.toISOString(),
    pinnedAt: m.pinnedAt!.toISOString(),
  }));

  return NextResponse.json({ data });
});
