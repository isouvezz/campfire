import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

/**
 * GET /api/v1/notifications — 현재 사용자의 알림 목록 (스레드 답글)
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const limit = Math.min(parseInt(req.nextUrl.searchParams.get('limit') ?? '30', 10) || 30, 50);
  const cursor = req.nextUrl.searchParams.get('cursor') ?? undefined;
  const unreadOnly = req.nextUrl.searchParams.get('unread') === 'true';

  const notifications = await prisma.notification.findMany({
    where: {
      userId: session.user.id,
      ...(unreadOnly ? { isRead: false } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    include: {
      message: {
        select: {
          id: true,
          content: true,
          threadId: true,
          user: { select: { id: true, name: true, avatarUrl: true } },
          channel: { select: { id: true, name: true, classId: true, type: true } },
        },
      },
    },
  });

  const hasMore = notifications.length > limit;
  const items = hasMore ? notifications.slice(0, limit) : notifications;

  // unread 전체 카운트 — unreadOnly 모드에선 결과 그대로 사용 가능 (별도 query 불필요).
  // 일반 모드에선 페이지 안의 unread만 알 수 있어 정확한 수치를 위해 count() 필요.
  const unreadCount = unreadOnly
    ? items.filter((n) => !n.isRead).length
    : await prisma.notification.count({
        where: { userId: session.user.id, isRead: false },
      });

  return NextResponse.json({
    data: items.map((n) => ({
      id: n.id,
      type: n.type,
      isRead: n.isRead,
      channelId: n.channelId,
      classId: n.classId,
      createdAt: n.createdAt.toISOString(),
      message: {
        id: n.message.id,
        content: n.message.content,
        parentMessageId: n.message.threadId,
        author: {
          id: n.message.user.id,
          name: n.message.user.name,
          avatarUrl: n.message.user.avatarUrl,
        },
        channel: {
          id: n.message.channel.id,
          name: n.message.channel.name,
          classId: n.message.channel.classId,
          type: n.message.channel.type,
        },
      },
    })),
    meta: {
      unreadCount,
      pagination: {
        nextCursor: hasMore && items.length > 0 ? items[items.length - 1]!.id : null,
        hasMore,
      },
    },
  });
});
