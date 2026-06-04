import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

/**
 * 차단 해제 — path의 userId 대상으로 현재 사용자의 차단을 제거. 멱등(deleteMany).
 */
export const DELETE = withErrorHandler(
  async (_req: Request, { params }: { params: Promise<{ userId: string }> }) => {
    const session = await auth();
    if (!session?.user) {
      return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
    }

    const { userId } = await params;

    await prisma.userBlock.deleteMany({
      where: { blockerId: session.user.id, blockedId: userId },
    });

    return NextResponse.json({ data: { ok: true } });
  },
);
