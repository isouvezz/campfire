import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

// C3: server-side sliding window rate limit — 400ms per userId:classId
// Slightly less than client 500ms to avoid race. Module-scoped (reset on server restart).
const lastPostMap = new Map<string, number>();

type Params = { params: Promise<{ classId: string }> };

export async function POST(req: NextRequest, { params }: Params) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  const userId = session.user.id as string;
  const isAdmin = (session.user as { id: string; role?: string }).role === 'ADMIN';

  let userRole = 'student';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId, classId } },
    });
    if (!enrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: '수강 중인 클래스가 아닙니다' } }, { status: 403 });
    }
    userRole = enrollment.role.toLowerCase();
  } else {
    userRole = 'admin';
  }

  // C3: server-side rate limit (400ms window)
  const rateLimitKey = `${userId}:${classId}`;
  const last = lastPostMap.get(rateLimitKey) ?? 0;
  const now = Date.now();
  if (now - last < 400) {
    return NextResponse.json(
      { error: { code: 'RATE_LIMIT', message: '너무 빠르게 전송 중입니다' } },
      { status: 429 },
    );
  }
  lastPostMap.set(rateLimitKey, now);

  const body = (await req.json().catch(() => ({}))) as { text?: unknown };
  if (typeof body.text !== 'string') {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'text 필드가 필요합니다' } }, { status: 400 });
  }
  const trimmed = body.text.trim();
  if (!trimmed) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '빈 메시지는 전송할 수 없습니다' } }, { status: 400 });
  }
  if (trimmed.length > 100) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '메시지는 100자를 초과할 수 없습니다' } }, { status: 400 });
  }

  const message = await prisma.loungeMessage.create({
    data: { classId, userId, text: trimmed },
    include: { user: { select: { name: true } } },
  });

  return NextResponse.json({
    data: {
      id: message.id,
      userId: message.userId,
      userName: message.user.name,
      userRole: userRole.toUpperCase(),
      text: message.text,
      createdAt: message.createdAt.toISOString(),
    },
  });
}

export async function GET(req: NextRequest, { params }: Params) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  const userId = session.user.id as string;
  const isAdmin = (session.user as { id: string; role?: string }).role === 'ADMIN';

  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId, classId } },
    });
    if (!enrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: '수강 중인 클래스가 아닙니다' } }, { status: 403 });
    }
  }

  const url = new URL(req.url);
  const limitParam = url.searchParams.get('limit');
  const beforeParam = url.searchParams.get('before');

  const limit = Math.min(parseInt(limitParam ?? '50', 10) || 50, 100);
  const before = beforeParam ? new Date(beforeParam) : new Date();
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const rows = await prisma.loungeMessage.findMany({
    where: {
      classId,
      deletedAt: null,
      createdAt: {
        lt: before,
        gt: cutoff,
      },
    },
    orderBy: { createdAt: 'desc' },
    take: limit + 1,
    include: { user: { select: { name: true } } },
  });

  const hasMore = rows.length > limit;
  const messages = rows.slice(0, limit).map((m) => ({
    id: m.id,
    userId: m.userId,
    userName: m.user.name,
    userRole: 'STUDENT', // default; role from enrollment not fetched in bulk for perf
    text: m.text,
    createdAt: m.createdAt.toISOString(),
  }));

  // Enrich with enrollment roles in a single query
  const userIds = [...new Set(messages.map((m) => m.userId))];
  const enrollments = await prisma.enrollment.findMany({
    where: { classId, userId: { in: userIds } },
    select: { userId: true, role: true },
  });
  const roleMap = new Map(enrollments.map((e) => [e.userId, e.role]));
  const enriched = messages.map((m) => ({
    ...m,
    userRole: roleMap.get(m.userId)?.toString() ?? 'STUDENT',
  }));

  return NextResponse.json({ data: { messages: enriched, hasMore } });
}
