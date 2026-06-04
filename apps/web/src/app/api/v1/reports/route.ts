import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canModerateReports } from '@/lib/report-auth';
import { $Enums } from '@prisma/client';

const REASONS: readonly $Enums.ReportReason[] = ['SPAM', 'HARASSMENT', 'INAPPROPRIATE', 'OTHER'];

interface PostBody {
  targetType?: unknown;
  targetUserId?: unknown;
  targetMessageId?: unknown;
  classId?: unknown;
  reason?: unknown;
  note?: unknown;
}

/**
 * 신고 생성 — body { targetType, targetUserId, targetMessageId?, classId, reason, note? }.
 * 인증 필수, 본인 신고 불가, reason은 4종만 허용.
 */
export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body: PostBody = await req.json().catch(() => ({}));
  const targetType = typeof body.targetType === 'string' ? body.targetType : '';
  const targetUserId = typeof body.targetUserId === 'string' ? body.targetUserId : '';
  const targetMessageId = typeof body.targetMessageId === 'string' ? body.targetMessageId : null;
  const classId = typeof body.classId === 'string' ? body.classId : '';
  const reason = typeof body.reason === 'string' ? body.reason : '';
  const note = typeof body.note === 'string' ? body.note : '';

  if (!targetType || !targetUserId || !classId || !reason) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '필수 필드 누락' } }, { status: 400 });
  }
  if (targetUserId === session.user.id) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '본인은 신고할 수 없습니다' } }, { status: 400 });
  }
  if (!(REASONS as readonly string[]).includes(reason)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '잘못된 사유' } }, { status: 400 });
  }
  if (targetType !== 'USER' && targetType !== 'MESSAGE') {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '잘못된 대상 유형' } }, { status: 400 });
  }

  // 신고자가 해당 클래스 멤버인지 검증 (DM 컨텍스트 신고는 범위 밖 — classId 필수)
  const enr = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { id: true },
  });
  if (!enr) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '해당 클래스 멤버만 신고할 수 있습니다' } }, { status: 403 });
  }

  // 메시지 신고는 작성자를 서버에서 도출 (클라 위조 방지)
  let resolvedTargetUserId = targetUserId;
  if (targetType === 'MESSAGE') {
    if (!targetMessageId) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'targetMessageId가 필요합니다' } }, { status: 400 });
    }
    const msg = await prisma.message.findUnique({
      where: { id: targetMessageId },
      select: { userId: true, channelId: true },
    });
    if (!msg) {
      return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '대상 메시지를 찾을 수 없습니다' } }, { status: 400 });
    }
    resolvedTargetUserId = msg.userId;
  }

  await prisma.report.create({
    data: {
      reporterId: session.user.id,
      targetType: targetType as $Enums.ReportTargetType,
      targetUserId: resolvedTargetUserId,
      targetMessageId: targetMessageId ?? null,
      classId,
      reason: reason as $Enums.ReportReason,
      note: note.slice(0, 500) || null,
    },
  });

  return NextResponse.json({ data: { ok: true } }, { status: 201 });
});

/**
 * 신고 목록 조회 — ?classId=&status=. 매니저/ADMIN만. 기본 status=PENDING.
 */
export const GET = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const classId = searchParams.get('classId') ?? '';
  const status = searchParams.get('status') ?? 'PENDING';

  if (!classId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId가 필요합니다' } }, { status: 400 });
  }

  const allowed = await canModerateReports(session.user.id, session.user.role, classId);
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '권한이 없습니다' } }, { status: 403 });
  }

  const reports = await prisma.report.findMany({
    where: { classId, status: status as $Enums.ReportStatus },
    include: {
      reporter: { select: { id: true, name: true } },
      targetUser: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  // 신고된 메시지 내용 배치 조회 (N+1 회피)
  const messageIds = [...new Set(reports.map((r) => r.targetMessageId).filter((id): id is string => !!id))];
  const messages = messageIds.length
    ? await prisma.message.findMany({
        where: { id: { in: messageIds } },
        select: { id: true, content: true, deletedAt: true },
      })
    : [];
  const messageMap = new Map(messages.map((m) => [m.id, m]));

  const enriched = reports.map((r) => {
    let targetMessageContent: string | null = null;
    if (r.targetMessageId) {
      const m = messageMap.get(r.targetMessageId);
      // 삭제됐거나 없으면 null (UI에서 표시 처리)
      targetMessageContent = m && !m.deletedAt ? m.content : null;
    }
    return { ...r, targetMessageContent };
  });

  return NextResponse.json({ data: { reports: enriched } });
});
