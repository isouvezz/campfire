import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { $Enums } from '@prisma/client';

const STATUSES: readonly $Enums.ReportStatus[] = ['RESOLVED', 'DISMISSED'];

type RouteContext = { params: Promise<{ id: string }> };

/**
 * 신고 처리(글로벌) — body { status, resolutionNote? }. ADMIN 전용.
 * status는 RESOLVED|DISMISSED만 허용. (웹 PATCH 미러 + audit 로깅)
 */
export const PATCH = withErrorHandler(async (req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { status?: unknown; resolutionNote?: unknown };
  const status = typeof body.status === 'string' ? body.status : '';
  const resolutionNote = typeof body.resolutionNote === 'string' ? body.resolutionNote.slice(0, 500) : null;

  if (!(STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '잘못된 상태 (RESOLVED|DISMISSED)' } }, { status: 400 });
  }

  const report = await prisma.report.findUnique({ where: { id }, select: { id: true, classId: true } });
  if (!report) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: '신고를 찾을 수 없습니다' } }, { status: 404 });
  }

  await prisma.report.update({
    where: { id },
    data: {
      status: status as $Enums.ReportStatus,
      resolvedById: session.user.id,
      resolvedAt: new Date(),
      resolutionNote,
    },
  });

  await logAudit({
    userId: session.user.id,
    action: 'report.resolve',
    target: id,
    details: { status, classId: report.classId },
  });

  return NextResponse.json({ data: { ok: true } });
});
