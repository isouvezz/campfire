import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

function isAdmin(role?: string): boolean { return role === 'ADMIN'; }

/** GET — 최근 N건 run history (default 50, max 200). */
export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user || !isAdmin(session.user.role)) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'admin only' } }, { status: 403 });
  }
  const { name } = await params;
  const url = new URL(req.url);
  const limit = Math.min(parseInt(url.searchParams.get('limit') ?? '50', 10) || 50, 200);

  const runs = await prisma.cronJobRun.findMany({
    where: { jobName: name },
    orderBy: { startedAt: 'desc' },
    take: limit,
  });

  return NextResponse.json({
    data: runs.map((r) => ({
      id: r.id,
      startedAt: r.startedAt.toISOString(),
      endedAt: r.endedAt?.toISOString() ?? null,
      durationMs: r.durationMs,
      status: r.status,
      errorMessage: r.errorMessage,
      resultJson: r.resultJson,
      triggeredBy: r.triggeredBy,
    })),
  });
}
