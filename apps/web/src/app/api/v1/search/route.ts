import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const q = req.nextUrl.searchParams.get('q') ?? '';
  const channelId = req.nextUrl.searchParams.get('channelId');
  const userId = req.nextUrl.searchParams.get('userId');
  const limit = Math.min(parseInt(req.nextUrl.searchParams.get('limit') ?? '20', 10) || 20, 50);

  if (!q || q.length < 2) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Query must be at least 2 characters' } }, { status: 400 });
  }

  const messages = await prisma.message.findMany({
    where: {
      deletedAt: null,
      content: { contains: q, mode: 'insensitive' },
      ...(channelId ? { channelId } : {}),
      ...(userId ? { userId } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: {
      user: { select: { id: true, name: true } },
      channel: { select: { id: true, name: true } },
    },
  });

  const data = messages.map((m) => ({
    id: m.id,
    channelId: m.channelId,
    channelName: m.channel.name,
    userId: m.user.id,
    userName: m.user.name,
    content: m.content,
    createdAt: m.createdAt.toISOString(),
  }));

  return NextResponse.json({ data });
});
