import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string }> };

// User.status enum 값 → 응답 status 매핑.
// INVISIBLE은 'offline'으로 노출 (사용자가 명시한 invisible 의도 존중).
function mapStatus(dbStatus: string): 'online' | 'idle' | 'dnd' | 'offline' {
  const lower = dbStatus.toLowerCase();
  if (lower === 'invisible') return 'offline';
  if (lower === 'online' || lower === 'idle' || lower === 'dnd') return lower;
  return 'offline';
}

export const GET = withErrorHandler(async (_req: Request, { params }: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';

  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }

  // 클래스의 모든 enrollment + user info
  const enrollments = await prisma.enrollment.findMany({
    where: { classId },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          avatarUrl: true,
          status: true,
          statusMessage: true,
          statusEmoji: true,
        },
      },
    },
  });

  // KST 오늘 00:00을 UTC로 환산
  const kstNow = new Date();
  const kstOffsetMs = 9 * 60 * 60 * 1000;
  const kstNowMs = kstNow.getTime() + kstOffsetMs;
  const kstStartOfDayMs = Math.floor(kstNowMs / (24 * 60 * 60 * 1000)) * (24 * 60 * 60 * 1000);
  const startOfDayUtc = new Date(kstStartOfDayMs - kstOffsetMs);

  const sessions = await prisma.activitySession.findMany({
    where: {
      classId,
      startedAt: { gte: startOfDayUtc },
    },
    orderBy: { startedAt: 'asc' },
  });

  // userId별 집계
  const byUser = new Map<string, {
    firstEnteredAt: Date | null;
    activeMs: number;
    lastActivityAt: Date | null;
  }>();

  const nowMs = Date.now();
  for (const s of sessions) {
    const acc = byUser.get(s.userId) ?? { firstEnteredAt: null, activeMs: 0, lastActivityAt: null };
    if (!acc.firstEnteredAt || s.startedAt < acc.firstEnteredAt) {
      acc.firstEnteredAt = s.startedAt;
    }
    if (!acc.lastActivityAt || s.startedAt > acc.lastActivityAt) {
      acc.lastActivityAt = s.startedAt;
    }
    const endMs = s.endedAt ? s.endedAt.getTime() : nowMs;
    acc.activeMs += Math.max(0, endMs - s.startedAt.getTime());
    byUser.set(s.userId, acc);
  }

  const members = enrollments.map((e) => {
    const stats = byUser.get(e.user.id) ?? { firstEnteredAt: null, activeMs: 0, lastActivityAt: null };
    return {
      userId: e.user.id,
      name: e.user.name,
      avatarUrl: e.user.avatarUrl,
      role: e.role,
      status: mapStatus(e.user.status),
      statusMessage: e.user.status === 'INVISIBLE' ? null : e.user.statusMessage,
      statusEmoji: e.user.status === 'INVISIBLE' ? null : e.user.statusEmoji,
      firstEnteredAt: stats.firstEnteredAt?.toISOString() ?? null,
      activeMs: stats.activeMs,
      lastActivityAt: stats.lastActivityAt?.toISOString() ?? null,
    };
  });

  return NextResponse.json({ data: { members } });
});
