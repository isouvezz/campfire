import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

/**
 * 강의 개폐 상태 조회 — 사이드바 강의 entry의 LIVE/준비 중 표시용.
 *
 * - Class.lectureOpen이 ground truth (LiveKit 폴링 제거).
 * - 호출자는 클래스 enrollment 보유자만.
 */
export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { userId: true },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const cls = await prisma.class.findUnique({
    where: { id: classId },
    select: { lectureOpen: true, lectureAiEnabled: true },
  });

  return NextResponse.json(
    { data: { open: cls?.lectureOpen ?? false, aiSummaryEnabled: cls?.lectureAiEnabled ?? true } },
    { headers: { 'Cache-Control': 'no-store' } },
  );
});
