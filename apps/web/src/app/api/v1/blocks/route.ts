import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { getBlockedUserIds } from '@/lib/blocks';

/**
 * 차단 목록 조회 — 현재 사용자가 차단한 사용자 ID 배열.
 */
export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const blockedUserIds = await getBlockedUserIds(session.user.id);
  return NextResponse.json({ data: { blockedUserIds } });
});

/**
 * 사용자 차단 — body { blockedId }. 본인 차단 불가. 멱등(upsert).
 */
export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = (await req.json()) as { blockedId?: unknown };
  const blockedId = typeof body.blockedId === 'string' ? body.blockedId : '';

  if (!blockedId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'blockedId is required' } }, { status: 400 });
  }
  if (blockedId === session.user.id) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Cannot block yourself' } }, { status: 400 });
  }

  await prisma.userBlock.upsert({
    where: { blockerId_blockedId: { blockerId: session.user.id, blockedId } },
    update: {},
    create: { blockerId: session.user.id, blockedId },
  });

  return NextResponse.json({ data: { ok: true } }, { status: 201 });
});
