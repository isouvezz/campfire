import { NextResponse } from 'next/server';
import cronParser from 'cron-parser';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

function isAdmin(role?: string): boolean { return role === 'ADMIN'; }

/** GET — 등록된 cron 목록 + 각 job의 마지막 run + 다음 실행 시각. */
export async function GET(): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user || !isAdmin(session.user.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'admin only' } }, { status: 403 });
  }

  const jobs = await prisma.cronJob.findMany({
    orderBy: { name: 'asc' },
    include: {
      runs: {
        take: 1,
        orderBy: { startedAt: 'desc' },
      },
    },
  });

  const data = jobs.map((j) => {
    let nextRunAt: string | null = null;
    try {
      const interval = cronParser.parseExpression(j.expression, { tz: j.timezone });
      nextRunAt = interval.next().toISOString();
    } catch { /* invalid expression — null */ }
    const lastRun = j.runs[0] ?? null;
    return {
      name: j.name,
      expression: j.expression,
      description: j.description,
      enabled: j.enabled,
      timezone: j.timezone,
      nextRunAt,
      lastRun: lastRun ? {
        startedAt: lastRun.startedAt.toISOString(),
        endedAt: lastRun.endedAt?.toISOString() ?? null,
        durationMs: lastRun.durationMs,
        status: lastRun.status,
        errorMessage: lastRun.errorMessage,
        triggeredBy: lastRun.triggeredBy,
      } : null,
    };
  });

  return NextResponse.json({ data });
}
