import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

// 핀 토글
export const POST = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ messageId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { messageId } = await params;

  const message = await prisma.message.findUnique({
    where: { id: messageId, deletedAt: null },
    include: { channel: { select: { classId: true } } },
  });

  if (!message) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Message not found' } }, { status: 404 });
  }

  // DM 채널이 아닌 경우 enrollment 확인
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: message.channel.classId } },
  });

  if (!enrollment && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const isPinned = !!message.pinnedAt;

  await prisma.message.update({
    where: { id: messageId },
    data: { pinnedAt: isPinned ? null : new Date() },
  });

  return NextResponse.json({
    data: { action: isPinned ? 'unpinned' : 'pinned' },
  });
});
