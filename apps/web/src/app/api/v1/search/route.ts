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

  const isAdmin = session.user.role === 'ADMIN';

  // 유저가 접근 가능한 채널만 검색 (enrollment + 비공개 채널 멤버 체크)
  const messages = await prisma.message.findMany({
    where: {
      deletedAt: null,
      content: { contains: q, mode: 'insensitive' },
      ...(channelId ? { channelId } : {}),
      ...(userId ? { userId } : {}),
      channel: {
        OR: [
          // 공개 채널: 등록된 클래스의 채널
          {
            isPrivate: false,
            class: { enrollments: { some: { userId: session.user.id } } },
          },
          // 비공개 채널: 멤버이거나 강사
          {
            isPrivate: true,
            OR: [
              { members: { some: { userId: session.user.id } } },
              { class: { enrollments: { some: { userId: session.user.id, role: 'INSTRUCTOR' } } } },
            ],
          },
          // DM 채널
          { type: 'DM', name: { contains: session.user.id } },
          // 어드민은 전체
          ...(isAdmin ? [{}] : []),
        ],
      },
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
