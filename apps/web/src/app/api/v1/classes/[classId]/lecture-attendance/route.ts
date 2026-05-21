import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

/** 'YYYY-MM-DD' → 해당 일 KST 00:00:00 (UTC Date). 잘못된 형식은 null. */
function parseKstDate(s: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  // KST = UTC+9. KST 00:00 = UTC (전날) 15:00.
  const d = new Date(`${s}T00:00:00+09:00`);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * 강의 출입 기록 (DwellSession type=VIDEO_LECTURE) 조회 — 매니저 이상만.
 *
 * 1 row = 사용자 1회 입장. startedAt + endedAt 페어. endedAt=null이면 아직 입장 중.
 * 데이터 출처: LiveKit webhook (participant_joined/left).
 *
 * 쿼리:
 *   - limit (default 200, max 500)
 *   - cursor (DwellSession id) — 무한 스크롤
 * 정렬: startedAt DESC (최신순).
 */
export const GET = withErrorHandler(async (req: NextRequest, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { role: true },
  });

  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin && (!enrollment || !isManagementRole(enrollment.role))) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: '매니저 이상 권한이 필요합니다' } },
      { status: 403 },
    );
  }

  const searchParams = req.nextUrl.searchParams;
  const limit = Math.min(Math.max(parseInt(searchParams.get('limit') ?? '200', 10) || 200, 1), 500);
  const cursor = searchParams.get('cursor');
  // from/to: 'YYYY-MM-DD' (KST). 해당 일 00:00 ~ 23:59:59.999 KST 범위 startedAt 매칭.
  const fromStr = searchParams.get('from');
  const toStr = searchParams.get('to');
  const dateFilter: { gte?: Date; lte?: Date } = {};
  if (fromStr) {
    const d = parseKstDate(fromStr);
    if (d) dateFilter.gte = d;
  }
  if (toStr) {
    const d = parseKstDate(toStr);
    if (d) dateFilter.lte = new Date(d.getTime() + 24 * 60 * 60 * 1000 - 1);
  }

  const sessions = await prisma.dwellSession.findMany({
    where: {
      classId,
      type: 'VIDEO_LECTURE',
      ...(Object.keys(dateFilter).length > 0 ? { startedAt: dateFilter } : {}),
    },
    orderBy: { startedAt: 'desc' },
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    select: {
      id: true,
      userId: true,
      startedAt: true,
      endedAt: true,
      metaJson: true,
    },
  });

  const hasMore = sessions.length > limit;
  const items = hasMore ? sessions.slice(0, limit) : sessions;

  const userIds = [...new Set(items.map((s) => s.userId))];
  const users = userIds.length === 0 ? [] : await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, name: true, avatarUrl: true },
  });
  const userMap = new Map(users.map((u) => [u.id, u]));

  const data = items.map((s) => {
    const u = userMap.get(s.userId);
    const durationSec = s.endedAt ? Math.max(0, Math.floor((s.endedAt.getTime() - s.startedAt.getTime()) / 1000)) : null;
    // 기존 row (metaJson NULL)는 publisher로 fallback (이전엔 publisher만 기록됐음).
    const meta = (s.metaJson ?? null) as { mode?: 'publisher' | 'viewer' } | null;
    const mode: 'publisher' | 'viewer' = meta?.mode === 'viewer' ? 'viewer' : 'publisher';
    return {
      id: s.id,
      userId: s.userId,
      userName: u?.name ?? '(알 수 없음)',
      userAvatarUrl: u?.avatarUrl ?? null,
      startedAt: s.startedAt.toISOString(),
      endedAt: s.endedAt?.toISOString() ?? null,
      durationSec,
      mode,
    };
  });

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
