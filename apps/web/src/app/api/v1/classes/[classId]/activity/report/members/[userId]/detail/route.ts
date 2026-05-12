import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string; userId: string }> };

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 370;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

function kstDateToUtc(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(utc - KST_OFFSET_MS);
}

function toKstDateString(d: Date): string {
  const kst = new Date(d.getTime() + KST_OFFSET_MS);
  const y = kst.getUTCFullYear();
  const mo = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const da = String(kst.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

export const GET = withErrorHandler(async (req: Request, { params }: Ctx) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId, userId } = await params;
  const isAdmin = session.user.role === 'ADMIN';
  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }

  const url = new URL(req.url);
  const startParam = url.searchParams.get('start');
  const endParam = url.searchParams.get('end');
  const nowUtc = new Date();
  const defaultEnd = new Date(nowUtc.getTime() + ONE_DAY_MS);
  const defaultStart = new Date(defaultEnd.getTime() - 7 * ONE_DAY_MS);
  const startUtc = startParam ? kstDateToUtc(startParam) : defaultStart;
  const endUtc = endParam ? kstDateToUtc(endParam) : defaultEnd;

  if (!startUtc || !endUtc) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'start/end는 YYYY-MM-DD 형식' } }, { status: 400 });
  }
  if (startUtc.getTime() >= endUtc.getTime()) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'start는 end보다 이전' } }, { status: 400 });
  }
  const totalDays = Math.round((endUtc.getTime() - startUtc.getTime()) / ONE_DAY_MS);
  if (totalDays > MAX_RANGE_DAYS) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: `최대 ${MAX_RANGE_DAYS}일` } }, { status: 400 });
  }

  const videoTarget = `class-${classId}`;

  const [activityDailyRows, messageDailyRows, videoDailyRows, attendanceDailyRows, channelRows, videoSessionRows, channelNames] = await Promise.all([
    prisma.$queryRaw<Array<{ date: string; activity_ms: bigint }>>(Prisma.sql`
      SELECT TO_CHAR((started_at AT TIME ZONE 'Asia/Seoul')::date, 'YYYY-MM-DD') AS date,
             SUM(
               CASE WHEN ended_at IS NULL
                 THEN (EXTRACT(EPOCH FROM (NOW() - started_at)) * 1000)::bigint
                 ELSE duration_ms::bigint
               END
             )::bigint AS activity_ms
      FROM activity_sessions
      WHERE class_id = ${classId} AND user_id = ${userId}
        AND started_at >= ${startUtc} AND started_at < ${endUtc}
      GROUP BY date
    `),

    prisma.$queryRaw<Array<{ date: string; message_count: bigint }>>(Prisma.sql`
      SELECT TO_CHAR((m.created_at AT TIME ZONE 'Asia/Seoul')::date, 'YYYY-MM-DD') AS date,
             COUNT(*)::bigint AS message_count
      FROM messages m
      JOIN channels c ON c.id = m.channel_id
      WHERE c.class_id = ${classId} AND m.user_id = ${userId}
        AND m.created_at >= ${startUtc} AND m.created_at < ${endUtc}
        AND m.deleted_at IS NULL
      GROUP BY date
    `),

    // 일별 비디오 시간 — 단일 페어 최대 4시간 cap (LiveKit webhook 누락 방어).
    prisma.$queryRaw<Array<{ date: string; video_ms: bigint }>>(Prisma.sql`
      WITH events AS (
        SELECT action, created_at,
               LAG(action) OVER (ORDER BY created_at) AS prev_action,
               LAG(created_at) OVER (ORDER BY created_at) AS prev_at
        FROM audit_logs
        WHERE target = ${videoTarget} AND user_id = ${userId}
          AND action IN ('VIDEO_JOIN', 'VIDEO_LEAVE')
          AND created_at >= ${startUtc} AND created_at < ${endUtc}
      )
      SELECT TO_CHAR((prev_at AT TIME ZONE 'Asia/Seoul')::date, 'YYYY-MM-DD') AS date,
             SUM(LEAST((EXTRACT(EPOCH FROM (created_at - prev_at)) * 1000)::bigint, 14400000::bigint))::bigint AS video_ms
      FROM events
      WHERE action = 'VIDEO_LEAVE' AND prev_action = 'VIDEO_JOIN'
      GROUP BY date
    `),

    // 출석 = 해당 클래스에 ActivitySession이 있는 날 (KST 기준 DISTINCT date).
    // attendance 테이블은 미사용 상태 — ActivitySession 기반으로 derive.
    prisma.$queryRaw<Array<{ date: string }>>(Prisma.sql`
      SELECT DISTINCT TO_CHAR((started_at AT TIME ZONE 'Asia/Seoul')::date, 'YYYY-MM-DD') AS date
      FROM activity_sessions
      WHERE class_id = ${classId} AND user_id = ${userId}
        AND started_at >= ${startUtc} AND started_at < ${endUtc}
    `),

    prisma.$queryRaw<Array<{ channel_id: string; dwell_ms: bigint; message_count: bigint }>>(Prisma.sql`
      WITH dwell AS (
        SELECT channel_id, SUM(duration_ms)::bigint AS dwell_ms
        FROM channel_dwell_sessions
        WHERE class_id = ${classId} AND user_id = ${userId}
          AND started_at >= ${startUtc} AND started_at < ${endUtc}
          AND ended_at IS NOT NULL
        GROUP BY channel_id
      ),
      msgs AS (
        SELECT m.channel_id, COUNT(*)::bigint AS message_count
        FROM messages m
        JOIN channels c ON c.id = m.channel_id
        WHERE c.class_id = ${classId} AND m.user_id = ${userId}
          AND m.created_at >= ${startUtc} AND m.created_at < ${endUtc}
          AND m.deleted_at IS NULL
        GROUP BY m.channel_id
      )
      SELECT COALESCE(d.channel_id, m.channel_id) AS channel_id,
             COALESCE(d.dwell_ms, 0)::bigint AS dwell_ms,
             COALESCE(m.message_count, 0)::bigint AS message_count
      FROM dwell d
      FULL OUTER JOIN msgs m ON m.channel_id = d.channel_id
    `),

    // 최근 비디오 세션 list — 단일 페어 최대 4시간 cap.
    prisma.$queryRaw<Array<{ started_at: Date; duration_ms: bigint }>>(Prisma.sql`
      WITH events AS (
        SELECT action, created_at,
               LAG(action) OVER (ORDER BY created_at) AS prev_action,
               LAG(created_at) OVER (ORDER BY created_at) AS prev_at
        FROM audit_logs
        WHERE target = ${videoTarget} AND user_id = ${userId}
          AND action IN ('VIDEO_JOIN', 'VIDEO_LEAVE')
          AND created_at >= ${startUtc} AND created_at < ${endUtc}
      )
      SELECT prev_at AS started_at,
             LEAST((EXTRACT(EPOCH FROM (created_at - prev_at)) * 1000)::bigint, 14400000::bigint) AS duration_ms
      FROM events
      WHERE action = 'VIDEO_LEAVE' AND prev_action = 'VIDEO_JOIN'
      ORDER BY prev_at DESC
      LIMIT 10
    `),

    prisma.channel.findMany({ where: { classId }, select: { id: true, name: true } }),
  ]);

  const activityDailyMap = new Map(activityDailyRows.map((r) => [r.date, Number(r.activity_ms)]));
  const messageDailyMap = new Map(messageDailyRows.map((r) => [r.date, Number(r.message_count)]));
  const videoDailyMap = new Map(videoDailyRows.map((r) => [r.date, Number(r.video_ms)]));
  const attendedSet = new Set(attendanceDailyRows.map((r) => r.date));
  const channelNameMap = new Map(channelNames.map((c) => [c.id, c.name]));

  // 일별 array — 전체 기간 채우기
  const daily: Array<{ date: string; activityMs: number; messageCount: number; videoMs: number; attended: boolean }> = [];
  for (let i = 0; i < totalDays; i++) {
    const d = new Date(startUtc.getTime() + i * ONE_DAY_MS);
    const dateStr = toKstDateString(d);
    daily.push({
      date: dateStr,
      activityMs: activityDailyMap.get(dateStr) ?? 0,
      messageCount: messageDailyMap.get(dateStr) ?? 0,
      videoMs: videoDailyMap.get(dateStr) ?? 0,
      attended: attendedSet.has(dateStr),
    });
  }

  const channels = channelRows
    .map((r) => ({
      channelId: r.channel_id,
      channelName: channelNameMap.get(r.channel_id) ?? '(삭제됨)',
      dwellMs: Number(r.dwell_ms),
      messageCount: Number(r.message_count),
    }))
    .filter((c) => c.dwellMs > 0 || c.messageCount > 0)
    .sort((a, b) => b.dwellMs - a.dwellMs);

  const videoSessions = videoSessionRows.map((r) => ({
    startedAt: r.started_at.toISOString(),
    durationMs: Number(r.duration_ms),
  }));

  return NextResponse.json({
    data: {
      range: { start: toKstDateString(startUtc), end: toKstDateString(endUtc), totalDays },
      daily,
      channels,
      videoSessions,
    },
  });
});
