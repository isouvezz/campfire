import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

type RouteContext = { params: Promise<{ channelId: string }> };

/**
 * 채널 즐겨찾기 toggle.
 * - 없음 → INSERT (position = 사용자의 해당 클래스 즐겨찾기 중 max + 1, 첫 추가는 0)
 * - 있음 → DELETE
 * - 응답: { favorited: boolean, position: number }
 */
export const POST = withErrorHandler(async (_req: Request, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const userId = session.user.id;
  const { channelId } = await ctx.params;

  const channel = await prisma.channel.findUnique({ where: { id: channelId } });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }
  if (channel.type !== 'TEXT' && channel.type !== 'ANNOUNCEMENT') {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: '즐겨찾기는 TEXT/ANNOUNCEMENT 채널만 가능합니다' } },
      { status: 400 },
    );
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId, classId: channel.classId } },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }

  const existing = await prisma.userChannelFavorite.findUnique({
    where: { userId_channelId: { userId, channelId } },
  });

  if (existing) {
    await prisma.userChannelFavorite.delete({ where: { userId_channelId: { userId, channelId } } });
    return NextResponse.json({ data: { favorited: false, position: existing.position } });
  }

  const created = await prisma.$transaction(async (tx) => {
    const agg = await tx.userChannelFavorite.aggregate({
      where: { userId, channel: { classId: channel.classId } },
      _max: { position: true },
    });
    const nextPosition = (agg._max.position ?? -1) + 1;
    // 즐겨찾기+숨김 동시 불가(spec) — 숨긴 채널을 즐겨찾기하면 숨김도 해제한다(자동 unhide).
    await tx.channelHide.deleteMany({ where: { userId, channelId } });
    return tx.userChannelFavorite.create({
      data: { userId, channelId, position: nextPosition },
    });
  }, { isolationLevel: 'Serializable' });

  return NextResponse.json({ data: { favorited: true, position: created.position } });
});
