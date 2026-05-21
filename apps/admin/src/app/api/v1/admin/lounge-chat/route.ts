import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { withErrorHandler } from '@/lib/api-error';
import { rateLimit } from '@/lib/rate-limit';
import type { Prisma } from '@prisma/client';

/** I1: Parse composite cursor "createdAt.toISOString()|id" */
function parseCursor(cursor: string): { date: Date; id: string } | null {
  const idx = cursor.lastIndexOf('|');
  if (idx < 0) return null;
  const dateStr = cursor.slice(0, idx);
  const id = cursor.slice(idx + 1);
  const date = new Date(dateStr);
  if (isNaN(date.getTime()) || !id) return null;
  return { date, id };
}

export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const url = req.nextUrl;
  const classId = url.searchParams.get('classId') ?? undefined;
  const userId = url.searchParams.get('userId') ?? undefined;
  const q = url.searchParams.get('q') ?? undefined;
  const from = url.searchParams.get('from') ?? undefined;
  const to = url.searchParams.get('to') ?? undefined;
  const cursor = url.searchParams.get('cursor') ?? undefined;
  const limitParam = url.searchParams.get('limit');
  const includeDeleted = url.searchParams.get('includeDeleted') === 'true';
  const limit = Math.min(parseInt(limitParam ?? '50', 10) || 50, 200);

  // I1: composite cursor pagination
  const parsedCursor = cursor ? parseCursor(cursor) : null;
  const cursorWhere: Prisma.LoungeMessageWhereInput | undefined = parsedCursor
    ? {
        OR: [
          { createdAt: { lt: parsedCursor.date } },
          { AND: [{ createdAt: parsedCursor.date }, { id: { lt: parsedCursor.id } }] },
        ],
      }
    : undefined;

  const where: Prisma.LoungeMessageWhereInput = {
    ...(classId && { classId }),
    ...(userId && { userId }),
    ...(q && { text: { contains: q, mode: 'insensitive' } }),
    ...(from && !to && { createdAt: { gte: new Date(from) } }),
    ...(to && !from && { createdAt: { lte: new Date(to) } }),
    ...(from && to && { createdAt: { gte: new Date(from), lte: new Date(to) } }),
    ...(cursorWhere ?? {}),
    ...(includeDeleted ? {} : { deletedAt: null }),
  };

  const rows = await prisma.loungeMessage.findMany({
    where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    include: {
      user: { select: { name: true } },
      class: { select: { name: true } },
    },
  });

  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit);
  // I1: composite nextCursor — "createdAt|id"
  const nextCursor = hasMore && items.length > 0
    ? `${items[items.length - 1]!.createdAt.toISOString()}|${items[items.length - 1]!.id}`
    : null;

  // Enrich userRole from enrollments
  const userClassPairs = [...new Set(items.map((m) => `${m.userId}:${m.classId}`))];
  const enrollments = userClassPairs.length > 0
    ? await prisma.enrollment.findMany({
        where: {
          OR: userClassPairs.map((pair) => {
            const [uid, cid] = pair.split(':');
            return { userId: uid, classId: cid };
          }),
        },
        select: { userId: true, classId: true, role: true },
      })
    : [];
  const roleMap = new Map(enrollments.map((e) => [`${e.userId}:${e.classId}`, e.role]));

  const messages = items.map((m) => ({
    id: m.id,
    classId: m.classId,
    className: m.class.name,
    userId: m.userId,
    userName: m.user.name,
    userRole: roleMap.get(`${m.userId}:${m.classId}`)?.toString() ?? 'STUDENT',
    text: m.text,
    createdAt: m.createdAt.toISOString(),
    deletedAt: m.deletedAt?.toISOString() ?? null,
  }));

  await logAudit({
    userId: session.user.id as string,
    action: 'LOUNGE_CHAT_ADMIN_VIEW',
    target: classId ?? 'all',
    details: { filters: { classId, userId, q, from, to } },
  });

  return NextResponse.json({ data: { messages, hasMore, nextCursor } });
});

export const DELETE = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  // Rate limit: 3 deletes per minute per IP (운영자 정상 작업은 여유 충분)
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  if (!rateLimit(ip, 3, 60_000)) {
    return NextResponse.json(
      { error: { code: 'RATE_LIMITED', message: 'Too many delete requests. Try again later.' } },
      { status: 429 },
    );
  }

  const url = req.nextUrl;
  const messageId = url.searchParams.get('id');
  if (!messageId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'id 파라미터 필요' } }, { status: 400 });
  }

  const message = await prisma.loungeMessage.findUnique({ where: { id: messageId } });
  if (!message) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: '메시지를 찾을 수 없습니다' } }, { status: 404 });
  }

  await prisma.loungeMessage.update({
    where: { id: messageId },
    data: { deletedAt: new Date() },
  });

  await logAudit({
    userId: session.user.id as string,
    action: 'LOUNGE_CHAT_ADMIN_DELETE',
    target: messageId,
    details: { classId: message.classId, userId: message.userId },
  });

  return NextResponse.json({ data: { ok: true } });
});
