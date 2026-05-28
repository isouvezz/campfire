import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

/**
 * GET /api/v1/admin/client-log — 클라이언트 측 사고/품질 로그 (트러블슈팅).
 * level / source / userId / 기간 / 사용자 이름·이메일 부분검색 필터.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const url = req.nextUrl;
  const level = url.searchParams.get('level');
  const source = url.searchParams.get('source');
  const userId = url.searchParams.get('userId');
  const userQuery = url.searchParams.get('user');
  const from = url.searchParams.get('from');
  const to = url.searchParams.get('to');
  const cursor = url.searchParams.get('cursor');
  const limitParam = url.searchParams.get('limit');
  const limit = Math.min(Math.max(parseInt(limitParam ?? '50', 10) || 50, 1), 200);

  const pathname = url.searchParams.get('pathname');
  const browser = url.searchParams.get('browser');
  const appVersion = url.searchParams.get('appVersion');

  const where: Record<string, unknown> = {};
  if (level) where['level'] = level;
  if (source) where['source'] = source;
  if (userId) where['userId'] = userId;
  if (pathname) where['pathname'] = { contains: pathname, mode: 'insensitive' };
  if (browser) where['browser'] = { contains: browser, mode: 'insensitive' };
  if (appVersion) where['appVersion'] = appVersion;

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
      const d = new Date(from);
      if (!isNaN(d.getTime())) createdAt['gte'] = d;
    }
    if (to) {
      const d = new Date(to);
      if (!isNaN(d.getTime())) createdAt['lte'] = d;
    }
    if (Object.keys(createdAt).length > 0) where['createdAt'] = createdAt;
  }

  const logs = await prisma.clientLog.findMany({
    where,
    select: {
      id: true,
      userId: true,
      level: true,
      source: true,
      message: true,
      pathname: true,
      fingerprint: true,
      appVersion: true,
      browser: true,
      os: true,
      stack: true,
      diagnostics: true,
      context: true,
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
