import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const POST = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;

  await prisma.voiceParticipant.deleteMany({
    where: { channelId, userId: session.user.id },
  });

  // VOICE_CHANNEL dwell close (no-op if already ended via heartbeat sweep or webhook)
  try {
    const row = await prisma.dwellSession.findFirst({
      where: { userId: session.user.id, type: 'VOICE_CHANNEL', targetId: channelId },
      orderBy: { startedAt: 'desc' },
    });
    if (row && !row.endedAt) {
      await prisma.dwellSession.update({ where: { id: row.id }, data: { endedAt: new Date() } });
    }
  } catch (e) {
    console.error('[voice-leave] dwell close failed', e);
  }

  return NextResponse.json({ data: { ok: true } });
});
