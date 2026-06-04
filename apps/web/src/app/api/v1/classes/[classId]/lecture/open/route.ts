import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isLectureModerator } from '@campfire/shared';
import { emitLectureStatus } from '@/lib/lecture-lifecycle';

/**
 * 강의 열기 — 모더레이터(강사·보조강사·매니저)만.
 * body { aiSummaryEnabled: boolean }. 이미 열려 있으면 멱등(상태 유지).
 */
export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { role: true },
  });
  // 글로벌 ADMIN은 enrollment 역할과 무관하게 허용(channels·attendance 등 형제 라우트와 일관).
  if (session.user.role !== 'ADMIN' && (!enrollment || !isLectureModerator(enrollment.role))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '강의를 열 권한이 없습니다' } }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as { aiSummaryEnabled?: boolean };
  const aiSummaryEnabled = body.aiSummaryEnabled !== false; // 기본 ON

  const cls = await prisma.class.findUnique({ where: { id: classId }, select: { lectureOpen: true, lectureAiEnabled: true } });
  if (cls?.lectureOpen) {
    return NextResponse.json({ data: { open: true, aiSummaryEnabled: cls.lectureAiEnabled } });
  }

  await prisma.class.update({
    where: { id: classId },
    data: { lectureOpen: true, lectureAiEnabled: aiSummaryEnabled, lectureOpenedAt: new Date(), lectureOpenedById: session.user.id },
  });
  // 열림을 등록자 전원에 실시간 푸시 → 사이드바 강의 entry가 즉시 LIVE·클릭가능(폴링 ~40초 지연 제거).
  await emitLectureStatus(classId, true, aiSummaryEnabled);
  return NextResponse.json({ data: { open: true, aiSummaryEnabled } });
});
