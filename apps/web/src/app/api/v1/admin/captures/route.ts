import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { groupByJob, type CaptureRow, type SkipRow, type RosterMember } from '@/features/captures/lib/group-captures';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE = /^[A-Za-z0-9_-]{1,64}$/;

export async function GET(req: Request): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, { status: 401 });
  if (session.user.role !== 'ADMIN') return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'x' } }, { status: 403 });

  const sp = new URL(req.url).searchParams;
  const classId = sp.get('classId');
  const date = sp.get('date');
  if (!classId || !SAFE.test(classId)) return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId required' } }, { status: 400 });
  if (!date || !DATE_RE.test(date)) return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'date required' } }, { status: 400 });

  const start = new Date(`${date}T00:00:00+09:00`);
  const end = new Date(`${date}T24:00:00+09:00`);
  const [captures, skips, enrollments] = await Promise.all([
    prisma.capture.findMany({ where: { classId, capturedAt: { gte: start, lt: end } }, select: { id: true, userId: true, jobId: true, capturedAt: true }, orderBy: { capturedAt: 'asc' } }),
    prisma.captureSkip.findMany({ where: { classId, capturedAt: { gte: start, lt: end } }, select: { userId: true, jobId: true, reason: true, capturedAt: true } }),
    prisma.enrollment.findMany({ where: { classId }, select: { userId: true, user: { select: { name: true } } } }),
  ]);
  const roster: RosterMember[] = enrollments.map((e) => ({ userId: e.userId, name: e.user.name }));
  const capRows: CaptureRow[] = captures.map((c) => ({ id: c.id, userId: c.userId, jobId: c.jobId, capturedAt: c.capturedAt.toISOString() }));
  const skipRows: SkipRow[] = skips.map((s) => ({ userId: s.userId, jobId: s.jobId, reason: s.reason, capturedAt: s.capturedAt.toISOString() }));
  return NextResponse.json({ data: { jobs: groupByJob(capRows, skipRows, roster), roster } });
}
