import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canViewCaptures } from '@/lib/capture-access';
import { groupByJob, type CaptureRow, type SkipRow, type RosterMember } from '@/features/captures/lib/group-captures';
import { parseFaceBox } from '@/features/camera/lib/face-detect-lib';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(req: Request, { params }: { params: Promise<{ classId: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  if (!(await canViewCaptures(session.user, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No access' } }, { status: 403 });
  }
  const date = new URL(req.url).searchParams.get('date');
  if (!date || !DATE_RE.test(date)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'date=YYYY-MM-DD required' } }, { status: 400 });
  }
  // KST 하루 → UTC 범위 (KST = UTC+9)
  const start = new Date(`${date}T00:00:00+09:00`);
  const end = new Date(`${date}T24:00:00+09:00`);

  const [captures, skips, enrollments] = await Promise.all([
    prisma.capture.findMany({
      where: { classId, capturedAt: { gte: start, lt: end } },
      select: { id: true, userId: true, jobId: true, capturedAt: true, faceConfidence: true, faceBox: true },
      orderBy: { capturedAt: 'asc' },
    }),
    prisma.captureSkip.findMany({
      where: { classId, capturedAt: { gte: start, lt: end } },
      select: { userId: true, jobId: true, reason: true, capturedAt: true },
    }),
    prisma.enrollment.findMany({
      where: { classId },
      select: { userId: true, user: { select: { name: true } } },
    }),
  ]);

  const roster: RosterMember[] = enrollments.map((e) => ({ userId: e.userId, name: e.user.name }));
  const capRows: CaptureRow[] = captures.map((c) => ({
    id: c.id, userId: c.userId, jobId: c.jobId, capturedAt: c.capturedAt.toISOString(),
    faceConfidence: c.faceConfidence ?? null,
    faceBox: parseFaceBox(c.faceBox),
  }));
  const skipRows: SkipRow[] = skips.map((s) => ({ userId: s.userId, jobId: s.jobId, reason: s.reason, capturedAt: s.capturedAt.toISOString() }));

  return NextResponse.json({ data: { jobs: groupByJob(capRows, skipRows, roster), roster } });
}
