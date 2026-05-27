import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { classId: true, type: true, isPrivate: true },
  });

  if (!channel || channel.type !== 'VOICE') {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Voice channel not found' } }, { status: 404 });
  }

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
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a member of this private channel' } }, { status: 403 });
    }
  }

  const participants = await prisma.voiceParticipant.findMany({
    where: { channelId },
    include: { user: { select: { id: true, name: true, avatarUrl: true } } },
    orderBy: { joinedAt: 'asc' },
  });

  const data = participants.map((p) => ({
    userId: p.user.id,
    userName: p.user.name,
    avatarUrl: p.user.avatarUrl,
    joinedAt: p.joinedAt.toISOString(),
  }));

  return NextResponse.json({ data });
});
