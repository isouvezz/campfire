import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canManageChannelMeta } from '@/lib/permissions/channel-access';

export const DELETE = withErrorHandler(async (
  _req: Request, { params }: { params: Promise<{ channelId: string; groupId: string }> },
) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { channelId, groupId } = await params;

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { id: true, classId: true },
  });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    select: { role: true },
  });
  const allowed = await canManageChannelMeta({
    channelId, userId: session.user.id, classId: channel.classId,
    enrollment, userRole: session.user.role,
  });
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot manage groups' } }, { status: 403 });
  }

  await prisma.channelGroup.deleteMany({ where: { channelId, groupId } });
  return NextResponse.json({ data: { removed: groupId } });
});
