import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;

  // enrollment 확인
  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { classId: true, isPrivate: true },
  });

  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
  });

  if (!enrollment && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  if (channel.isPrivate && !isManagementRole(enrollment?.role) && session.user.role !== 'ADMIN') {
    const member = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId, userId: session.user.id } },
    });
    if (!member) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a member' } }, { status: 403 });
    }
  }

  const pins = await prisma.message.findMany({
    where: { channelId, deletedAt: null, pinnedAt: { not: null } },
    orderBy: { pinnedAt: 'desc' },
    include: { user: { select: { id: true, name: true, avatarUrl: true } } },
  });

  const data = pins.map((m) => ({
    id: m.id,
    channelId: m.channelId,
    userId: m.user.id,
    userName: m.user.name,
    userAvatarUrl: m.user.avatarUrl,
    content: m.content,
    createdAt: m.createdAt.toISOString(),
    pinnedAt: m.pinnedAt!.toISOString(),
  }));

  return NextResponse.json({ data });
});
