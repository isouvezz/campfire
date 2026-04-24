import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

/**
 * GET /api/v1/mentions — 현재 사용자가 @멘션된 메시지 목록
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const limit = Math.min(parseInt(req.nextUrl.searchParams.get('limit') ?? '30', 10) || 30, 50);
  const cursor = req.nextUrl.searchParams.get('cursor') ?? undefined;

  const userName = session.user.name ?? '';

  // mentions JSON 배열에 사용자 이름이 포함된 메시지 검색
  // 또는 content에 @사용자이름 이 포함된 메시지
  const messages = await prisma.message.findMany({
    where: {
      deletedAt: null,
      userId: { not: session.user.id }, // 본인이 쓴 메시지 제외
      content: { contains: `@${userName}`, mode: 'insensitive' },
    },
    orderBy: { createdAt: 'desc' },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      user: { select: { id: true, name: true, avatarUrl: true } },
      channel: { select: { id: true, name: true, classId: true } },
    },
  });

  const hasMore = messages.length > limit;
  const items = hasMore ? messages.slice(0, limit) : messages;

  const data = items.map((m) => ({
    id: m.id,
    channelId: m.channel.id,
    channelName: m.channel.name,
    classId: m.channel.classId,
    userId: m.user.id,
    userName: m.user.name,
    userAvatarUrl: m.user.avatarUrl,
    content: m.content,
    createdAt: m.createdAt.toISOString(),
  }));

  return NextResponse.json({
    data,
    meta: {
      pagination: {
        nextCursor: hasMore && items.length > 0 ? items[items.length - 1]!.id : null,
        hasMore,
      },
    },
  });
});
