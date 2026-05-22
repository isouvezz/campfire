import { NextResponse } from 'next/server';
import { Prisma, type DwellType } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { parseKstDateToUtc, formatUtcToKstDateString } from '@/lib/kst-date';
import { isManagementRole } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string }> };

const MAX_RANGE_DAYS = 370;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const ROLE_PRIORITY: Record<string, number> = {
  INSTRUCTOR: 0, ASSISTANT: 1, MANAGER: 2, MENTOR: 3, STUDENT: 4,
};

export const GET = withErrorHandler(async (req: Request, { params }: Ctx) => {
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

  const url = new URL(req.url);
  const startParam = url.searchParams.get('start');
  const endParam = url.searchParams.get('end');

  const nowUtc = new Date();
  const defaultEnd = new Date(nowUtc.getTime() + ONE_DAY_MS);
  const defaultStart = new Date(defaultEnd.getTime() - 7 * ONE_DAY_MS);

  const startUtc = startParam ? parseKstDateToUtc(startParam) : defaultStart;
  const endUtc = endParam ? parseKstDateToUtc(endParam) : defaultEnd;

  if (!startUtc || !endUtc) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'start/end는 YYYY-MM-DD 형식' } }, { status: 400 });
  }
  if (startUtc.getTime() >= endUtc.getTime()) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'start는 end보다 이전이어야 함' } }, { status: 400 });
  }
  const totalDays = Math.round((endUtc.getTime() - startUtc.getTime()) / ONE_DAY_MS);
  if (totalDays > MAX_RANGE_DAYS) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: `최대 ${MAX_RANGE_DAYS}일까지 조회 가능` } }, { status: 400 });
  }
  if (endUtc.getTime() > nowUtc.getTime() + 2 * ONE_DAY_MS) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'end는 미래일 수 없음' } }, { status: 400 });
  }

  const enrollments = await prisma.enrollment.findMany({
    where: { classId },
    include: { user: { select: { id: true, name: true, avatarUrl: true } } },
  });

  const memberMap = new Map<string, { name: string; avatarUrl: string | null; role: typeof enrollments[number]['role'] }>();
  for (const e of enrollments) {
    memberMap.set(e.user.id, { name: e.user.name, avatarUrl: e.user.avatarUrl, role: e.role });
  }
  const userIds = enrollments.map((e) => e.user.id);

  if (userIds.length === 0) {
    return NextResponse.json({
      data: {
        range: { start: formatUtcToKstDateString(startUtc), end: formatUtcToKstDateString(endUtc), totalDays },
        members: [],
      },
    });
  }

  const videoTarget = `class-${classId}`;

  const [
    activityRows,
    messageRows,
    videoRows,
    dwellRows,
    dwellTopChannelRows,
    channelPopularityRows,
    attendanceRows,
    classChannels,
  ] = await Promise.all([
    prisma.$queryRaw<Array<{ user_id: string; active_ms: bigint }>>(Prisma.sql`
      SELECT user_id, SUM(
        CASE WHEN ended_at IS NULL
          THEN (EXTRACT(EPOCH FROM (NOW() - started_at)) * 1000)::bigint
          ELSE duration_ms::bigint
        END
      )::bigint AS active_ms
      FROM activity_sessions
      WHERE class_id = ${classId}
        AND started_at >= ${startUtc}
        AND started_at < ${endUtc}
        AND user_id = ANY(${userIds}::text[])
      GROUP BY user_id
    `),

    prisma.$queryRaw<Array<{ user_id: string; message_count: bigint }>>(Prisma.sql`
      SELECT m.user_id, COUNT(*)::bigint AS message_count
      FROM messages m
      JOIN channels c ON c.id = m.channel_id
      WHERE c.class_id = ${classId}
        AND m.user_id = ANY(${userIds}::text[])
        AND m.created_at >= ${startUtc}
        AND m.created_at < ${endUtc}
        AND m.deleted_at IS NULL
      GROUP BY m.user_id
    `),

    // 비디오 시간: VIDEO_JOIN ↔ VIDEO_LEAVE 페어 SUM.
    // 단일 페어 최대 4시간 cap — LiveKit participant_left webhook 누락/지연 방어
    // (브라우저 종료 후 webhook 늦게 도착하면 9시간+ 페어가 생기는 케이스 관찰됨).
    prisma.$queryRaw<Array<{ user_id: string; video_ms: bigint }>>(Prisma.sql`
      WITH events AS (
        SELECT user_id, action, created_at,
               LAG(action) OVER (PARTITION BY user_id ORDER BY created_at) AS prev_action,
               LAG(created_at) OVER (PARTITION BY user_id ORDER BY created_at) AS prev_at
        FROM audit_logs
        WHERE target = ${videoTarget}
          AND action IN ('VIDEO_JOIN', 'VIDEO_LEAVE')
          AND user_id IS NOT NULL
          AND user_id = ANY(${userIds}::text[])
          AND created_at >= ${startUtc}
          AND created_at < ${endUtc}
      )
      SELECT user_id, SUM(LEAST((EXTRACT(EPOCH FROM (created_at - prev_at)) * 1000)::bigint, 14400000::bigint))::bigint AS video_ms
      FROM events
      WHERE action = 'VIDEO_LEAVE' AND prev_action = 'VIDEO_JOIN'
      GROUP BY user_id
    `),

    // DwellSession 기반 type별 시간. open 세션은 NOW까지 보간.
    // DM은 classId IS NULL(클래스 무관 전역)로 저장되므로 클래스 활동 리포트에서 제외 —
    // 포함 시 다른 클래스/전역 DM이 합산되어 누적이 부풀려지는 스코프 불일치 발생.
    prisma.$queryRaw<Array<{ user_id: string; type: DwellType; duration_sec: bigint }>>(Prisma.sql`
      SELECT
        user_id,
        type,
        SUM(EXTRACT(EPOCH FROM (COALESCE(ended_at, NOW()) - started_at)))::bigint AS duration_sec
      FROM dwell_sessions
      WHERE user_id = ANY(${userIds}::text[])
        AND started_at >= ${startUtc}
        AND started_at < ${endUtc}
        AND class_id = ${classId}
      GROUP BY user_id, type
    `),

    // Phase 4a Task 15 — topChannels: DwellSession 기반 CHAT_CHANNEL + VOICE_CHANNEL top 3/user.
    prisma.$queryRaw<Array<{ user_id: string; channel_id: string; dwell_ms: bigint }>>(Prisma.sql`
      WITH per_user_channel AS (
        SELECT
          user_id,
          target_id AS channel_id,
          SUM(EXTRACT(EPOCH FROM (COALESCE(ended_at, NOW()) - started_at)) * 1000)::bigint AS dwell_ms
        FROM dwell_sessions
        WHERE class_id = ${classId}
          AND user_id = ANY(${userIds}::text[])
          AND started_at >= ${startUtc}
          AND started_at < ${endUtc}
          AND type IN ('CHAT_CHANNEL', 'VOICE_CHANNEL')
          AND target_id IS NOT NULL
        GROUP BY user_id, target_id
      ),
      ranked AS (
        SELECT user_id, channel_id, dwell_ms,
               ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY dwell_ms DESC) AS rn
        FROM per_user_channel
      )
      SELECT user_id, channel_id, dwell_ms
      FROM ranked
      WHERE rn <= 3
    `),

    // 인기 채널: 채널별 전수 집계 (멤버 무관 전체 합). 멤버별 top3 부분합과 달리
    // 모든 멤버·모든 채널을 포함하므로 "활동 종류" 차트의 CHAT/VOICE 합과 정합한다.
    prisma.$queryRaw<Array<{ channel_id: string; dwell_ms: bigint }>>(Prisma.sql`
      SELECT
        target_id AS channel_id,
        SUM(EXTRACT(EPOCH FROM (COALESCE(ended_at, NOW()) - started_at)) * 1000)::bigint AS dwell_ms
      FROM dwell_sessions
      WHERE class_id = ${classId}
        AND user_id = ANY(${userIds}::text[])
        AND started_at >= ${startUtc}
        AND started_at < ${endUtc}
        AND type IN ('CHAT_CHANNEL', 'VOICE_CHANNEL')
        AND target_id IS NOT NULL
      GROUP BY target_id
      ORDER BY dwell_ms DESC
      LIMIT 50
    `),

    // 출석 = 해당 클래스에 ActivitySession이 있는 날 (KST 기준 DISTINCT date).
    // attendance 테이블은 미사용 상태 (frontend 호출 없음) — ActivitySession 기반으로 derive.
    prisma.$queryRaw<Array<{ user_id: string; attended_days: bigint }>>(Prisma.sql`
      SELECT user_id, COUNT(DISTINCT (started_at AT TIME ZONE 'Asia/Seoul')::date)::bigint AS attended_days
      FROM activity_sessions
      WHERE class_id = ${classId}
        AND user_id = ANY(${userIds}::text[])
        AND started_at >= ${startUtc}
        AND started_at < ${endUtc}
      GROUP BY user_id
    `),

    prisma.channel.findMany({
      where: { classId },
      select: { id: true, name: true },
    }),
  ]);

  // Batch additional channel-name fetch — topChannels/channelPopularity target_id 중 class 채널에
  // 없는 것 (cross-class 안전망) 보강. 음성 채널 ID가 분리된 경우 대비.
  const referencedChannelIds = new Set([
    ...dwellTopChannelRows.map((r) => r.channel_id),
    ...channelPopularityRows.map((r) => r.channel_id),
  ]);
  const knownChannelIds = new Set(classChannels.map((c) => c.id));
  const missingChannelIds = [...referencedChannelIds].filter((id) => !knownChannelIds.has(id));
  const extraChannels = missingChannelIds.length > 0
    ? await prisma.channel.findMany({
        where: { id: { in: missingChannelIds } },
        select: { id: true, name: true },
      })
    : [];
  const channelNameMap = new Map([
    ...classChannels.map((c) => [c.id, c.name] as const),
    ...extraChannels.map((c) => [c.id, c.name] as const),
  ]);

  const activityMap = new Map(activityRows.map((r) => [r.user_id, Number(r.active_ms)]));
  const messageMap = new Map(messageRows.map((r) => [r.user_id, Number(r.message_count)]));
  const videoMap = new Map(videoRows.map((r) => [r.user_id, Number(r.video_ms)]));
  const attendanceMap = new Map(attendanceRows.map((r) => [r.user_id, Number(r.attended_days)]));

  // Phase 4a Task 15 — per-type duration map. DM은 클래스 무관 전역이라 리포트에서 제외(쿼리 단계).
  type PerTypeDurations = {
    chatChannelSec: number;
    voiceSec: number;
    loungeSec: number;
    videoLectureSec: number;
  };
  const dwellByUser = new Map<string, PerTypeDurations>();
  for (const r of dwellRows) {
    const acc = dwellByUser.get(r.user_id) ?? {
      chatChannelSec: 0,
      voiceSec: 0,
      loungeSec: 0,
      videoLectureSec: 0,
    };
    const sec = Number(r.duration_sec);
    if (r.type === 'CHAT_CHANNEL') acc.chatChannelSec += sec;
    else if (r.type === 'VOICE_CHANNEL') acc.voiceSec += sec;
    else if (r.type === 'LOUNGE') acc.loungeSec += sec;
    else if (r.type === 'VIDEO_LECTURE') acc.videoLectureSec += sec;
    dwellByUser.set(r.user_id, acc);
  }

  // 인기 채널 전수 집계 → 채널명 매핑.
  const channelPopularity = channelPopularityRows.map((r) => ({
    channelId: r.channel_id,
    channelName: channelNameMap.get(r.channel_id) ?? '(삭제됨)',
    dwellMs: Number(r.dwell_ms),
  }));

  const topChannelMap = new Map<string, { channelId: string; channelName: string; dwellMs: number }[]>();
  for (const r of dwellTopChannelRows) {
    const list = topChannelMap.get(r.user_id) ?? [];
    list.push({
      channelId: r.channel_id,
      channelName: channelNameMap.get(r.channel_id) ?? '(삭제됨)',
      dwellMs: Number(r.dwell_ms),
    });
    topChannelMap.set(r.user_id, list);
  }

  const members = userIds.map((uid) => {
    const m = memberMap.get(uid)!;
    const dwell = dwellByUser.get(uid);
    return {
      userId: uid,
      name: m.name,
      avatarUrl: m.avatarUrl,
      role: m.role,
      activityMs: activityMap.get(uid) ?? 0,
      messageCount: messageMap.get(uid) ?? 0,
      videoMs: videoMap.get(uid) ?? 0,
      topChannels: topChannelMap.get(uid) ?? [],
      attendedDays: attendanceMap.get(uid) ?? 0,
      // Phase 4a Task 15 — additive per-type durations (seconds). DM은 클래스 무관 전역이라 제외.
      loungeDurationSec: dwell?.loungeSec ?? 0,
      voiceDurationSec: dwell?.voiceSec ?? 0,
      // VIDEO_LECTURE dwell 응답에 누락되어 강의 활동시간 통계 불가 → 추가.
      videoLectureDurationSec: dwell?.videoLectureSec ?? 0,
      // CHAT_CHANNEL은 dwell 직접 집계값을 싣는다 (프론트 역산 제거용).
      chatChannelDurationSec: dwell?.chatChannelSec ?? 0,
    };
  });

  members.sort((a, b) => {
    const pa = ROLE_PRIORITY[a.role] ?? 99;
    const pb = ROLE_PRIORITY[b.role] ?? 99;
    if (pa !== pb) return pa - pb;
    return a.name.localeCompare(b.name, 'ko');
  });

  return NextResponse.json({
    data: {
      range: { start: formatUtcToKstDateString(startUtc), end: formatUtcToKstDateString(endUtc), totalDays },
      members,
      channelPopularity,
    },
  });
});
