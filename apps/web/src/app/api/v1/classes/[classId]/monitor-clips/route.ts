import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canAccessMonitorClips } from '@/lib/monitor-clip-access';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request, { params }: { params: Promise<{ classId: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  if (!(await canAccessMonitorClips({ id: session.user.id, role: session.user.role }, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No access' } }, { status: 403 });
  }
  const date = new URL(req.url).searchParams.get('date');
  if (!date || !DATE_RE.test(date)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'date=YYYY-MM-DD required' } }, { status: 400 });
  }
  // KST 하루 → UTC 범위 (captures 라우트와 동일 관례)
  const start = new Date(`${date}T00:00:00+09:00`);
  const end = new Date(`${date}T24:00:00+09:00`);
  // 정규식은 통과하나 달력상 불가능한 날짜(예: 2026-13-45)는 Invalid Date → Prisma 500 방지.
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid date' } }, { status: 400 });
  }

  const rows = await prisma.monitorClip.findMany({
    where: { classId, requestedAt: { gte: start, lt: end } },
    select: {
      id: true, userId: true, requestedById: true, status: true, requestedAt: true, durationMs: true,
      user: { select: { name: true } },
      requestedBy: { select: { name: true } },
    },
    orderBy: { requestedAt: 'desc' },
  });

  const clips = rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    userName: r.user.name,
    requestedByName: r.requestedBy.name,
    status: r.status,
    requestedAt: r.requestedAt.toISOString(),
    durationMs: r.durationMs ?? null,
  }));
  return NextResponse.json({ data: { clips } });
}
