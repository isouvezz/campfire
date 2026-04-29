import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

type RouteContext = { params: Promise<{ classId: string }> };

interface AttendanceSession {
  id: string;
  joinedAt: string;
  leftAt: string | null;
  duration: number | null;
  user: { name: string; email: string };
}

/**
 * 클래스 출석 = LiveKit webhook이 AuditLog에 기록한 VIDEO_JOIN / VIDEO_LEAVE 이벤트를
 * 사용자별로 join↔leave 페어로 매칭해 세션 단위로 반환.
 *
 * 룸 이름 형식: `class-{classId}` (apps/web/src/app/api/livekit/token/route.ts:35)
 *
 * 보호 케이스:
 *   - 이중 JOIN(LEAVE 누락 후 재입장): 이전 JOIN을 leftAt=null로 닫고 새 세션 시작
 *   - 마지막에 LEAVE 없이 끝남: 진행 중 세션으로 leftAt=null 반환
 *   - userId가 null(삭제된 유저)이거나 user 관계 누락: 스킵
 */
export const GET = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { classId } = await ctx.params;

  const logs = await prisma.auditLog.findMany({
    where: {
      target: `class-${classId}`,
      action: { in: ['VIDEO_JOIN', 'VIDEO_LEAVE'] },
    },
    select: {
      id: true,
      userId: true,
      action: true,
      createdAt: true,
      user: { select: { name: true, email: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  type Log = typeof logs[number];
  const byUser = new Map<string, Log[]>();
  for (const log of logs) {
    if (!log.userId || !log.user) continue;
    const list = byUser.get(log.userId) ?? [];
    list.push(log);
    byUser.set(log.userId, list);
  }

  const sessions: AttendanceSession[] = [];
  for (const userLogs of byUser.values()) {
    let openJoin: Log | null = null;
    for (const log of userLogs) {
      if (log.action === 'VIDEO_JOIN') {
        if (openJoin && openJoin.user) {
          // 이전 JOIN의 LEAVE가 누락 — 진행 중 세션으로 마감
          sessions.push({
            id: openJoin.id,
            joinedAt: openJoin.createdAt.toISOString(),
            leftAt: null,
            duration: null,
            user: { name: openJoin.user.name, email: openJoin.user.email },
          });
        }
        openJoin = log;
      } else if (log.action === 'VIDEO_LEAVE' && openJoin && openJoin.user) {
        const durationSec = Math.round((log.createdAt.getTime() - openJoin.createdAt.getTime()) / 1000);
        sessions.push({
          id: openJoin.id,
          joinedAt: openJoin.createdAt.toISOString(),
          leftAt: log.createdAt.toISOString(),
          duration: durationSec,
          user: { name: openJoin.user.name, email: openJoin.user.email },
        });
        openJoin = null;
      }
    }
    if (openJoin && openJoin.user) {
      sessions.push({
        id: openJoin.id,
        joinedAt: openJoin.createdAt.toISOString(),
        leftAt: null,
        duration: null,
        user: { name: openJoin.user.name, email: openJoin.user.email },
      });
    }
  }

  // 최신 입장이 위로
  sessions.sort((a, b) => b.joinedAt.localeCompare(a.joinedAt));

  return NextResponse.json({ data: sessions });
});
