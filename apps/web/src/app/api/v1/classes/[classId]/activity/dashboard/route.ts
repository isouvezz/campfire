import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { parseKstDateToUtc } from '@/lib/kst-date';
import {
  DASHBOARD_RANGE_MAX_DAYS,
  isManagementRole,
  type ActivityDashboardResponseDto,
  type HeatmapBucketDto,
  type TimeSeriesPointDto,
  type TimelineMemberDto,
  type TimelineSessionDto,
} from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string }> };

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

// Phase 4b Task 7 — single aggregated dashboard endpoint.
// heatmap + timeseries + timeline 한 번에 반환 → 차트 4개 동시 loading 가능.
// range max 30일 강제 (DASHBOARD_RANGE_MAX_DAYS) — heatmap 자릿수/timeline rect 폭 보호.
export const GET = withErrorHandler(async (req: Request, { params }: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } },
      { status: 401 },
    );
  }

  const { classId } = await params;
  const isAdmin = session.user.role === 'ADMIN';

  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json(
        { error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } },
        { status: 403 },
      );
    }
  }

  const url = new URL(req.url);
  const startParam = url.searchParams.get('start');
  const endParam = url.searchParams.get('end');

  if (!startParam || !endParam) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'start/end query params required' } },
      { status: 400 },
    );
  }

  const startUtc = parseKstDateToUtc(startParam);
  const endUtc = parseKstDateToUtc(endParam);

  if (!startUtc || !endUtc) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'start/end는 YYYY-MM-DD 형식' } },
      { status: 400 },
    );
  }
  if (endUtc.getTime() <= startUtc.getTime()) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'end는 start보다 이후여야 함' } },
      { status: 400 },
    );
  }
  if (endUtc.getTime() - startUtc.getTime() > DASHBOARD_RANGE_MAX_DAYS * ONE_DAY_MS) {
    return NextResponse.json(
      {
        error: {
          code: 'RANGE_TOO_LARGE',
          message: `최대 ${DASHBOARD_RANGE_MAX_DAYS}일까지 조회 가능`,
        },
      },
      { status: 400 },
    );
  }

  // 세 query 병렬 실행 — heatmap raw / timeseries raw / timeline findMany + 멤버.
  // raw SQL은 KST 변환 후 EXTRACT — heatmap dayOfWeek/hour, timeseries 일자 모두 KST 기준.
  const [heatmapRows, timeseriesRows, sessionRows, memberRows] = await Promise.all([
    // 활동시간은 ActivitySession(클래스 단위 단일 세션) 기반 — dwell을 type 무필터로 SUM하면
    // 음성+채팅 동시 세션이 같은 wall-clock을 중복 합산한다. ActivitySession은 중복 없음.
    prisma.$queryRaw<Array<{ dayOfWeek: number; hour: number; durationSec: number }>>(Prisma.sql`
      SELECT
        EXTRACT(DOW FROM (started_at AT TIME ZONE 'Asia/Seoul'))::int AS "dayOfWeek",
        EXTRACT(HOUR FROM (started_at AT TIME ZONE 'Asia/Seoul'))::int AS "hour",
        SUM(CASE WHEN ended_at IS NULL
              THEN EXTRACT(EPOCH FROM (NOW() - started_at))
              ELSE duration_ms / 1000.0 END)::int AS "durationSec"
      FROM activity_sessions
      WHERE class_id = ${classId}
        AND started_at >= ${startUtc}
        AND started_at < ${endUtc}
      GROUP BY 1, 2
      ORDER BY 1, 2
    `),

    prisma.$queryRaw<Array<{ date: string; durationSec: number; uniqueUsers: number }>>(Prisma.sql`
      SELECT
        TO_CHAR(date_trunc('day', started_at AT TIME ZONE 'Asia/Seoul'), 'YYYY-MM-DD') AS "date",
        SUM(CASE WHEN ended_at IS NULL
              THEN EXTRACT(EPOCH FROM (NOW() - started_at))
              ELSE duration_ms / 1000.0 END)::int AS "durationSec",
        COUNT(DISTINCT user_id)::int AS "uniqueUsers"
      FROM activity_sessions
      WHERE class_id = ${classId}
        AND started_at >= ${startUtc}
        AND started_at < ${endUtc}
      GROUP BY 1
      ORDER BY 1
    `),

    prisma.dwellSession.findMany({
      where: {
        classId,
        startedAt: { gte: startUtc, lt: endUtc },
      },
      select: {
        userId: true,
        type: true,
        targetId: true,
        startedAt: true,
        endedAt: true,
      },
      orderBy: { startedAt: 'asc' },
    }),

    prisma.enrollment.findMany({
      where: { classId },
      select: { userId: true, user: { select: { name: true } } },
    }),
  ]);

  const heatmap: HeatmapBucketDto[] = heatmapRows.map((r) => ({
    dayOfWeek: r.dayOfWeek,
    hour: r.hour,
    durationSec: Number(r.durationSec),
  }));

  const timeseries: TimeSeriesPointDto[] = timeseriesRows.map((r) => ({
    date: r.date,
    durationSec: Number(r.durationSec),
    uniqueUsers: Number(r.uniqueUsers),
  }));

  const members: TimelineMemberDto[] = memberRows.map((e) => ({
    userId: e.userId,
    name: e.user.name,
  }));

  const sessions: TimelineSessionDto[] = sessionRows.map((s) => ({
    userId: s.userId,
    type: s.type,
    targetId: s.targetId,
    startedAt: s.startedAt.toISOString(),
    endedAt: s.endedAt ? s.endedAt.toISOString() : null,
  }));

  const body: ActivityDashboardResponseDto = {
    data: {
      heatmap,
      timeseries,
      timeline: { members, sessions },
      rangeStart: startUtc.toISOString(),
      rangeEnd: endUtc.toISOString(),
    },
  };

  return NextResponse.json(body);
});
