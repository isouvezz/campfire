import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;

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
