import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canViewRecordings } from '@/lib/recording-access';
import { isPlayable } from '@/features/recordings/_lib';

const LIST_LIMIT = 100;

export async function GET(_req: Request, { params }: { params: Promise<{ classId: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;
  if (!(await canViewRecordings(session.user, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No access' } }, { status: 403 });
  }

  const rows = await prisma.recording.findMany({
    where: { classId },
    orderBy: { startedAt: 'desc' },
    take: LIST_LIMIT,
    select: {
      id: true, startedAt: true, endedAt: true, durationMs: true,
      status: true, fileKey: true, fileSize: true, errorReason: true,
      aiSummaryEnabled: true,
    },
  });

  const recordings = rows.map((r) => ({
    id: r.id,
    startedAt: r.startedAt.toISOString(),
    endedAt: r.endedAt?.toISOString() ?? null,
    durationMs: r.durationMs,
    status: r.status,
    fileSize: r.fileSize?.toString() ?? null,
    errorReason: r.errorReason,
    aiSummaryEnabled: r.aiSummaryEnabled,
    playable: isPlayable(r.status, !!r.fileKey),
  }));

  return NextResponse.json({ data: { recordings } });
}
