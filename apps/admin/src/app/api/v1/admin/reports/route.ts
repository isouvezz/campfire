import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { $Enums } from '@prisma/client';

const STATUSES: readonly $Enums.ReportStatus[] = ['PENDING', 'RESOLVED', 'DISMISSED'];

/**
 * 신고 목록(글로벌) — ?status=&classId=. ADMIN 전용. 기본 status=PENDING.
 * 웹 신고함(클래스별)과 달리 전 클래스 신고를 한 곳에서 본다. reporter/targetUser/클래스명/메시지내용 enrich.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const url = req.nextUrl;
  const statusParam = url.searchParams.get('status') ?? 'PENDING';
  const status = (STATUSES as readonly string[]).includes(statusParam)
    ? (statusParam as $Enums.ReportStatus)
    : 'PENDING';
  const classId = url.searchParams.get('classId') ?? undefined;

  const reports = await prisma.report.findMany({
    where: { status, ...(classId ? { classId } : {}) },
    include: {
      reporter: { select: { id: true, name: true } },
      targetUser: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });

  // 클래스명 배치 조회 (Report에 class 관계 없음 → 별도 조회, N+1 회피).
  const classIds = [...new Set(reports.map((r) => r.classId))];
  const classes = classIds.length
    ? await prisma.class.findMany({ where: { id: { in: classIds } }, select: { id: true, name: true } })
    : [];
  const classMap = new Map(classes.map((c) => [c.id, c.name]));

  // 신고된 메시지 내용 배치 조회. 삭제됐거나 없으면 null.
  const messageIds = [...new Set(reports.map((r) => r.targetMessageId).filter((id): id is string => !!id))];
  const messages = messageIds.length
    ? await prisma.message.findMany({ where: { id: { in: messageIds } }, select: { id: true, content: true, deletedAt: true } })
    : [];
  const messageMap = new Map(messages.map((m) => [m.id, m]));

  const enriched = reports.map((r) => {
    let targetMessageContent: string | null = null;
    if (r.targetMessageId) {
      const m = messageMap.get(r.targetMessageId);
      targetMessageContent = m && !m.deletedAt ? m.content : null;
    }
    return {
      ...r,
      className: classMap.get(r.classId) ?? null,
      targetMessageContent,
    };
  });

  return NextResponse.json({ data: { reports: enriched } });
});
