import { NextResponse } from 'next/server';
import { Prisma, type DwellType } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole, type DerivedStatus } from '@campfire/shared';

type Ctx = { params: Promise<{ classId: string }> };

// User.status enum 값 → 응답 status 매핑.
// INVISIBLE은 'offline'으로 노출 (사용자가 명시한 invisible 의도 존중).
function mapStatus(dbStatus: string): 'online' | 'idle' | 'dnd' | 'offline' {
  const lower = dbStatus.toLowerCase();
  if (lower === 'invisible') return 'offline';
  if (lower === 'online' || lower === 'idle' || lower === 'dnd') return lower;
  return 'offline';
}

// Phase 4a Task 14 — heartbeat sweep 보정.
// presence-handler가 60s heartbeat을 받지만, 브라우저 종료/네트워크 단절로
// disconnect만 잡지 못한 경우 DB status는 ONLINE/IDLE/DND 그대로일 수 있다.
// 90s 동안 heartbeat 없으면 OFFLINE으로 derive.
const STALE_HEARTBEAT_MS = 90_000;

function deriveStatus(
  user: { status: string; lastHeartbeatAt: Date | null },
  nowMs: number,
): DerivedStatus {
  const dbStatus = user.status.toUpperCase();
  if (dbStatus === 'OFFLINE') return 'OFFLINE';
  if (dbStatus === 'INVISIBLE') return 'INVISIBLE';
  const isStale =
    !user.lastHeartbeatAt || nowMs - user.lastHeartbeatAt.getTime() > STALE_HEARTBEAT_MS;
  if (isStale) return 'OFFLINE';
  if (dbStatus === 'ONLINE' || dbStatus === 'IDLE' || dbStatus === 'DND') return dbStatus;
  return 'OFFLINE';
}

type ActiveDwellRow = {
  user_id: string;
  type: DwellType;
  target_id: string | null;
  started_at: Date;
};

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
          lastHeartbeatAt: true,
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

  // Phase 4a Task 14 — 활성 dwell 세션 1건/유저 (가장 최근 시작). DM은 classId=null도 포함하므로
  // classId 필터 없이 user 기준으로만 lookup.
  const userIds = enrollments.map((e) => e.user.id);
  const activeDwells = userIds.length > 0
    ? await prisma.$queryRaw<ActiveDwellRow[]>(Prisma.sql`
        SELECT DISTINCT ON (user_id) user_id, type, target_id, started_at
        FROM dwell_sessions
        WHERE user_id = ANY(${userIds}::text[])
          AND ended_at IS NULL
        ORDER BY user_id, started_at DESC
      `)
    : [];

  const dwellByUser = new Map<string, ActiveDwellRow>();
  for (const d of activeDwells) {
    dwellByUser.set(d.user_id, d);
  }

  // Batch channel label fetch (N+1 회피). CHAT_CHANNEL / VOICE_CHANNEL / DM targetId 수집.
  const labelChannelIds = [
    ...new Set(
      activeDwells
        .filter((d) => d.type === 'CHAT_CHANNEL' || d.type === 'VOICE_CHANNEL' || d.type === 'DM')
        .map((d) => d.target_id)
        .filter((t): t is string => Boolean(t)),
    ),
  ];
  const channels = labelChannelIds.length > 0
    ? await prisma.channel.findMany({
        where: { id: { in: labelChannelIds } },
        select: { id: true, name: true },
      })
    : [];
  const channelById = new Map(channels.map((c) => [c.id, c]));

  function resolveLabel(d: ActiveDwellRow): string | null {
    if (d.type === 'CHAT_CHANNEL' && d.target_id) {
      const ch = channelById.get(d.target_id);
      return ch ? `#${ch.name}` : null;
    }
    if (d.type === 'VOICE_CHANNEL' && d.target_id) {
      const ch = channelById.get(d.target_id);
      return ch ? `🔊 ${ch.name}` : null;
    }
    if (d.type === 'DM') return '@DM';
    if (d.type === 'LOUNGE') return '라운지';
    if (d.type === 'VIDEO_LECTURE') return '강의실';
    return null;
  }

  const members = enrollments.map((e) => {
    const stats = byUser.get(e.user.id) ?? { firstEnteredAt: null, activeMs: 0, lastActivityAt: null };
    const dwell = dwellByUser.get(e.user.id);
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
      derivedStatus: deriveStatus(e.user, nowMs),
      currentLocation: dwell
        ? {
            type: dwell.type,
            targetId: dwell.target_id,
            targetLabel: resolveLabel(dwell),
            startedAt: dwell.started_at.toISOString(),
          }
        : {
            type: null,
            targetId: null,
            targetLabel: null,
            startedAt: null,
          },
    };
  });

  return NextResponse.json({ data: { members } });
});
