import { NextResponse } from 'next/server';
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

  const sessions = await prisma.channelDwellSession.findMany({
    where: {
      userId,
      classId,
      startedAt: { gte: startOfDayUtc },
    },
    include: {
      channel: { select: { id: true, name: true, type: true } },
    },
    orderBy: { startedAt: 'asc' },
  });

  const byChannel = new Map<string, {
    channelName: string;
    channelType: 'TEXT' | 'ANNOUNCEMENT';
    durationMs: number;
    lastSeenAt: Date | null;
  }>();

  const nowMs = Date.now();
  for (const s of sessions) {
    // 안전망: TEXT/ANNOUNCEMENT 아닌 row 들어오면 skip
    if (s.channel.type !== 'TEXT' && s.channel.type !== 'ANNOUNCEMENT') continue;

    const acc = byChannel.get(s.channelId) ?? {
      channelName: s.channel.name,
      channelType: s.channel.type,
      durationMs: 0,
      lastSeenAt: null,
    };

    if (!acc.lastSeenAt || s.startedAt > acc.lastSeenAt) {
      acc.lastSeenAt = s.startedAt;
    }

    const endMs = s.endedAt ? s.endedAt.getTime() : nowMs;
    acc.durationMs += Math.max(0, endMs - s.startedAt.getTime());

    byChannel.set(s.channelId, acc);
  }

  const channels = Array.from(byChannel.entries())
    .map(([channelId, c]) => ({
      channelId,
      channelName: c.channelName,
      channelType: c.channelType,
      durationMs: c.durationMs,
      lastSeenAt: c.lastSeenAt?.toISOString() ?? null,
    }))
    .filter((c) => c.durationMs > 0)
    .sort((a, b) => b.durationMs - a.durationMs);

  return NextResponse.json({ data: { channels } });
});
