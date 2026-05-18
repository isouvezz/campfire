import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import * as Sentry from '@sentry/nextjs';
import type { MonitoringSummaryDto } from '@campfire/shared';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { getRoomServiceClient } from '@/lib/livekit';
import { parseRoomName } from '@/app/api/v1/livekit/webhook/parse-room-name';

/**
 * Admin monitoring summary — Phase 4b Task 13.
 *
 * 운영자가 실시간 동접 상태를 한 화면에서 확인할 수 있도록 클래스별 활성 사용자
 * 분포 + 전체 동접 + LiveKit 룸 정보를 단일 응답으로 묶는다.
 *
 * - Aggregation source: open `dwell_sessions` (ended_at IS NULL) per class/type.
 * - Total active users: heartbeat fresh (last 90s) AND status != OFFLINE.
 * - LiveKit rooms: graceful-degrade — listRooms 실패 시 빈 배열로 fallback.
 */

interface ClassAggRow {
  classId: string;
  className: string;
  activeUserCount: number;
  chatActiveCount: number;
  voiceActiveCount: number;
  loungeActiveCount: number;
  videoActiveCount: number;
}

const HEARTBEAT_FRESHNESS_MS = 90_000;

function isAdmin(role?: string): boolean {
  return role === 'ADMIN';
}

async function fetchLiveRooms(): Promise<MonitoringSummaryDto['liveRooms']> {
  try {
    const svc = getRoomServiceClient();
    const rooms = await svc.listRooms();
    const out: MonitoringSummaryDto['liveRooms'] = [];
    for (const room of rooms) {
      const parsed = parseRoomName(room.name);
      if (!parsed.classId || !parsed.kind) continue;
      // parseRoomName.kind is 'video' | 'lounge' — both included.
      out.push({
        name: room.name,
        kind: parsed.kind,
        classId: parsed.classId,
        participantCount: Number(room.numParticipants ?? 0),
      });
    }
    return out;
  } catch (error) {
    console.error('[monitoring] listRooms failed:', error);
    Sentry.captureException(error);
    return [];
  }
}

export const GET = withErrorHandler(async (_req: Request) => {
  void _req;
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'Login required' } },
      { status: 401 },
    );
  }
  if (!isAdmin(session.user.role)) {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'Admin only' } },
      { status: 403 },
    );
  }

  const [classRows, totalActiveUsers, liveRooms] = await Promise.all([
    prisma.$queryRaw<ClassAggRow[]>(Prisma.sql`
      SELECT
        c.id AS "classId",
        c.name AS "className",
        COUNT(DISTINCT d.user_id)::int AS "activeUserCount",
        COUNT(DISTINCT CASE WHEN d.type = 'CHAT_CHANNEL' THEN d.user_id END)::int AS "chatActiveCount",
        COUNT(DISTINCT CASE WHEN d.type = 'VOICE_CHANNEL' THEN d.user_id END)::int AS "voiceActiveCount",
        COUNT(DISTINCT CASE WHEN d.type = 'LOUNGE' THEN d.user_id END)::int AS "loungeActiveCount",
        COUNT(DISTINCT CASE WHEN d.type = 'VIDEO_LECTURE' THEN d.user_id END)::int AS "videoActiveCount"
      FROM classes c
      LEFT JOIN dwell_sessions d ON d.class_id = c.id AND d.ended_at IS NULL
      GROUP BY c.id, c.name, c.created_at
      ORDER BY c.created_at DESC
    `),
    prisma.user.count({
      where: {
        status: { not: 'OFFLINE' },
        lastHeartbeatAt: { gt: new Date(Date.now() - HEARTBEAT_FRESHNESS_MS) },
      },
    }),
    fetchLiveRooms(),
  ]);

  const payload: MonitoringSummaryDto = {
    classes: classRows.map((r) => ({
      classId: r.classId,
      className: r.className,
      activeUserCount: r.activeUserCount,
      chatActiveCount: r.chatActiveCount,
      voiceActiveCount: r.voiceActiveCount,
      loungeActiveCount: r.loungeActiveCount,
      videoActiveCount: r.videoActiveCount,
    })),
    totalActiveUsers,
    liveRooms,
    capturedAt: new Date().toISOString(),
  };

  return NextResponse.json({ data: payload });
});
