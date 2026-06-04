import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

type RouteContext = { params: Promise<{ channelId: string }> };

async function requireAccess(channelId: string) {
  const session = await auth();
  if (!session?.user) {
    return {
      error: NextResponse.json(
        { error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } },
        { status: 401 },
      ),
    };
  }
  const userId = session.user.id;

  const channel = await prisma.channel.findUnique({ where: { id: channelId } });
  if (!channel) {
    return {
      error: NextResponse.json(
        { error: { code: 'NOT_FOUND', message: 'Channel not found' } },
        { status: 404 },
      ),
    };
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId, classId: channel.classId } },
  });
  if (!enrollment) {
    return {
      error: NextResponse.json(
        { error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } },
        { status: 403 },
      ),
    };
  }

  return { userId };
}

/**
 * 채널 숨김(개인 뷰). enrollment 보유자 전원 가능.
 * 숨길 때 같은 채널의 즐겨찾기를 함께 삭제(즐겨찾기+숨김 동시 상태 방지) — 한 트랜잭션.
 */
export const POST = withErrorHandler(async (_req: Request, ctx: RouteContext) => {
  const { channelId } = await ctx.params;
  const access = await requireAccess(channelId);
  if (access.error) return access.error;
  const userId = access.userId;

  await prisma.$transaction(async (tx) => {
    await tx.channelHide.upsert({
      where: { userId_channelId: { userId, channelId } },
      create: { userId, channelId },
      update: {},
    });
    await tx.userChannelFavorite.deleteMany({ where: { userId, channelId } });
  });

  return NextResponse.json({ data: { ok: true } });
});

/** 채널 숨김 해제. */
export const DELETE = withErrorHandler(async (_req: Request, ctx: RouteContext) => {
  const { channelId } = await ctx.params;
  const access = await requireAccess(channelId);
  if (access.error) return access.error;

  await prisma.channelHide.deleteMany({ where: { userId: access.userId, channelId } });
  return NextResponse.json({ data: { ok: true } });
});
