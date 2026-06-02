import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isLectureModerator } from '@campfire/shared';
import { closeLecture } from '@/lib/lecture-lifecycle';

/** 강의 닫기 — 모더레이터만. closeLecture(멱등) 호출. */
export const POST = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { role: true },
  });
  // 글로벌 ADMIN은 enrollment 역할과 무관하게 허용(채널·출결 등 형제 라우트와 일관).
  if (session.user.role !== 'ADMIN' && (!enrollment || !isLectureModerator(enrollment.role))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: '강의를 닫을 권한이 없습니다' } }, { status: 403 });
  }

  await closeLecture(classId);
  return NextResponse.json({ data: { open: false } });
});
