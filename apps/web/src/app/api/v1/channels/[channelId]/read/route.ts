import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;
  const body = (await req.json()) as { messageId?: string };

  if (!body.messageId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'messageId required' } }, { status: 400 });
  }

  await prisma.channelReadState.upsert({
    where: { userId_channelId: { userId: session.user.id, channelId } },
    update: { lastReadMessageId: body.messageId, lastReadAt: new Date() },
    create: { userId: session.user.id, channelId, lastReadMessageId: body.messageId },
  });

  return NextResponse.json({ data: { ok: true } });
});
