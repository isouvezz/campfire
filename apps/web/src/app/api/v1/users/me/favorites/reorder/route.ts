import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

interface ReorderBody {
  classId?: unknown;
  channelIds?: unknown;
}

/**
 * 한 클래스의 즐겨찾기 채널 순서 재할당.
 * Body: { classId: string, channelIds: string[] }
 * channelIds는 새 순서. position이 0, 1, 2, ... 로 재할당된다.
 */
export const PATCH = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } },
      { status: 401 },
    );
  }
  const userId = session.user.id;

  const body: ReorderBody = await req.json().catch(() => ({}));
  const classId = typeof body.classId === 'string' ? body.classId : null;
  const channelIds = Array.isArray(body.channelIds) ? body.channelIds : null;

  if (!classId || !channelIds || channelIds.some((id) => typeof id !== 'string')) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'classId(string) + channelIds(string[]) 필요' } },
      { status: 400 },
    );
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId, classId } },
  });
  if (!enrollment) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } },
      { status: 403 },
    );
  }

  const userFavorites = await prisma.userChannelFavorite.findMany({
    where: { userId, channel: { classId } },
    include: { channel: { select: { classId: true } } },
  });
  const ownedIds = new Set(userFavorites.map((f) => f.channelId));

  const allValid = (channelIds as string[]).every((id) => ownedIds.has(id));
  if (!allValid) {
    return NextResponse.json(
      {
        error: {
          code: 'BAD_REQUEST',
          message: '요청에 사용자의 이 클래스 즐겨찾기가 아닌 channelId가 포함됨',
        },
      },
      { status: 400 },
    );
  }

  await prisma.$transaction(
    (channelIds as string[]).map((channelId, index) =>
      prisma.userChannelFavorite.update({
        where: { userId_channelId: { userId, channelId } },
        data: { position: index },
      }),
    ),
  );

  return NextResponse.json({ data: { ok: true } });
});
