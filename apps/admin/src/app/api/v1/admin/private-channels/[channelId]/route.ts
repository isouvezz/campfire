import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';

export const DELETE = withErrorHandler(async (
  _req: Request, { params }: { params: Promise<{ channelId: string }> },
) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN' } }, { status: 403 });
  }
  const { channelId } = await params;

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { id: true, name: true, classId: true, isPrivate: true, allowManagerBypass: true },
  });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
  }

  await prisma.channel.delete({ where: { id: channelId } });
  await logAudit({
    userId: session.user.id,
    action: 'ADMIN_DELETE_PRIVATE_CHANNEL',
    target: `channel:${channelId}`,
    details: {
      channelName: channel.name,
      classId: channel.classId,
      allowManagerBypass: channel.allowManagerBypass,
    },
  });

  return NextResponse.json({ data: { deleted: channelId } });
});
