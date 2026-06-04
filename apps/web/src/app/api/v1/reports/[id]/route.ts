import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canModerateReports } from '@/lib/report-auth';
import { $Enums } from '@prisma/client';

const STATUSES: readonly $Enums.ReportStatus[] = ['RESOLVED', 'DISMISSED'];

interface PatchBody {
  status?: unknown;
  resolutionNote?: unknown;
}

/**
 * 신고 처리 — body { status, resolutionNote? }. 매니저/ADMIN만.
 * status는 RESOLVED|DISMISSED만 허용.
 */
export const PATCH = withErrorHandler(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { id } = await params;
  const body: PatchBody = await req.json().catch(() => ({}));
  const status = typeof body.status === 'string' ? body.status : '';
  const resolutionNote = typeof body.resolutionNote === 'string' ? body.resolutionNote : null;

  if (!(STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '잘못된 상태' } }, { status: 400 });
  }

  const report = await prisma.report.findUnique({ where: { id }, select: { classId: true } });
  if (!report) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: '신고를 찾을 수 없습니다' } }, { status: 404 });
  }

  const allowed = await canModerateReports(session.user.id, session.user.role, report.classId);
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '권한이 없습니다' } }, { status: 403 });
  }

  await prisma.report.update({
    where: { id },
    data: {
      status: status as $Enums.ReportStatus,
      resolvedById: session.user.id,
      resolvedAt: new Date(),
      resolutionNote: resolutionNote ?? null,
    },
  });

  return NextResponse.json({ data: { ok: true } });
});
