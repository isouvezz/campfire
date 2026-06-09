import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isLectureModerator } from '@campfire/shared';
import { emitLectureStatus } from '@/lib/lecture-lifecycle';
import { postLectureSystemMessage } from '@/lib/lecture-system-message';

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

  // 실제 false→true 전환을 원자적으로 수행 — 위 findUnique는 비권위. 두 모더레이터가 동시에 열어도
  // lectureOpen=false 조건 updateMany는 단 1건만 count=1을 받아 시스템 메시지 중복을 막는다.
  const { count } = await prisma.class.updateMany({
    where: { id: classId, lectureOpen: false },
    data: { lectureOpen: true, lectureAiEnabled: aiSummaryEnabled, lectureOpenedAt: new Date(), lectureOpenedById: session.user.id },
  });
  // 열림을 등록자 전원에 실시간 푸시 → 사이드바 강의 entry가 즉시 LIVE·클릭가능(폴링 ~40초 지연 제거).
  await emitLectureStatus(classId, true, aiSummaryEnabled);
  // 강의 채팅에 "강의가 시작되었습니다" 시스템 메시지(봇) — 실제 전환을 이 호출이 수행했을 때만 1회.
  if (count === 1) {
    await postLectureSystemMessage(classId, 'open');
  }
  return NextResponse.json({ data: { open: true, aiSummaryEnabled } });
});
