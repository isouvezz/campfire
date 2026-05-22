import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string; userId: string }> };

export const GET = withErrorHandler(async (_req: Request, { params }: Ctx) => {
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

  // KST 오늘 00:00 UTC 환산 (Phase 1 endpoint 동일 로직)
  const kstNow = new Date();
  const kstOffsetMs = 9 * 60 * 60 * 1000;
  const kstNowMs = kstNow.getTime() + kstOffsetMs;
  const kstStartOfDayMs = Math.floor(kstNowMs / (24 * 60 * 60 * 1000)) * (24 * 60 * 60 * 1000);
  const startOfDayUtc = new Date(kstStartOfDayMs - kstOffsetMs);

  // 채널 dwell은 dwell_sessions(type=CHAT_CHANNEL) 단일 소스로 집계. open 세션은 NOW 보간
  // (P0 cron이 orphan을 cap). targetId=channelId.
  const rows = await prisma.$queryRaw<Array<{ channel_id: string; dwell_ms: bigint; last_seen_at: Date }>>(Prisma.sql`
    SELECT target_id AS channel_id,
           SUM(EXTRACT(EPOCH FROM (COALESCE(ended_at, NOW()) - started_at)) * 1000)::bigint AS dwell_ms,
           MAX(started_at) AS last_seen_at
    FROM dwell_sessions
    WHERE class_id = ${classId} AND user_id = ${userId}
      AND type = 'CHAT_CHANNEL' AND target_id IS NOT NULL
      AND started_at >= ${startOfDayUtc}
    GROUP BY target_id
  `);

  // 채널 메타(name/type) 조회 — TEXT/ANNOUNCEMENT만 노출 (기존 동작 유지).
  const channelMetas = rows.length > 0
    ? await prisma.channel.findMany({
        where: { id: { in: rows.map((r) => r.channel_id) } },
        select: { id: true, name: true, type: true },
      })
    : [];
  const metaMap = new Map(channelMetas.map((c) => [c.id, c]));

  const channels = rows
    .flatMap((r) => {
      const meta = metaMap.get(r.channel_id);
      if (!meta || (meta.type !== 'TEXT' && meta.type !== 'ANNOUNCEMENT')) return [];
      const durationMs = Number(r.dwell_ms);
      if (durationMs <= 0) return [];
      return [{
        channelId: r.channel_id,
        channelName: meta.name,
        channelType: meta.type as 'TEXT' | 'ANNOUNCEMENT',
        durationMs,
        lastSeenAt: r.last_seen_at?.toISOString() ?? null,
      }];
    })
    .sort((a, b) => b.durationMs - a.durationMs);

  return NextResponse.json({ data: { channels } });
});
