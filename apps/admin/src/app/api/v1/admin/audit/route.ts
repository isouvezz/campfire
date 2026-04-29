import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const url = req.nextUrl;
  const action = url.searchParams.get('action');
  const userId = url.searchParams.get('userId');
  // 사용자 이름·이메일 부분 검색. UUID로만 매칭하던 기존 userId와 별개.
  const userQuery = url.searchParams.get('user');
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const cursor = url.searchParams.get('cursor');
  const limitParam = url.searchParams.get('limit');
  const limit = Math.min(Math.max(parseInt(limitParam ?? '50', 10) || 50, 1), 200);

  const where: Record<string, unknown> = {};

  if (action) {
    where['action'] = action;
  }

  if (userId) {
    where['userId'] = userId;
  }

  if (userQuery && userQuery.trim().length > 0) {
    const q = userQuery.trim();
    where['user'] = {
      OR: [
        { name: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
      ],
    };
  }

  if (from || to) {
    const createdAt: Record<string, Date> = {};
    if (from) {
      const fromDate = new Date(from);
      if (!isNaN(fromDate.getTime())) {
        createdAt['gte'] = fromDate;
      }
    }
    if (to) {
      const toDate = new Date(to);
      if (!isNaN(toDate.getTime())) {
        createdAt['lte'] = toDate;
      }
    }
    if (Object.keys(createdAt).length > 0) {
      where['createdAt'] = createdAt;
    }
  }

  const logs = await prisma.auditLog.findMany({
    where,
    select: {
      id: true,
      userId: true,
      action: true,
      target: true,
      details: true,
      createdAt: true,
      user: { select: { name: true, email: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
  });

  const hasMore = logs.length > limit;
  const items = hasMore ? logs.slice(0, limit) : logs;
  const nextCursor = hasMore ? items[items.length - 1]?.id : null;

  return NextResponse.json({
    data: items,
    pagination: { nextCursor, hasMore },
  });
});
