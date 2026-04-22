import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

// 핀 토글
export async function POST(_req: Request, { params }: { params: Promise<{ messageId: string }> }) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { messageId } = await params;

  const message = await prisma.message.findUnique({
    where: { id: messageId, deletedAt: null },
  });

  if (!message) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Message not found' } }, { status: 404 });
  }

  const isPinned = !!message.pinnedAt;

  await prisma.message.update({
    where: { id: messageId },
    data: { pinnedAt: isPinned ? null : new Date() },
  });

  return NextResponse.json({
    data: { action: isPinned ? 'unpinned' : 'pinned' },
  });
}
