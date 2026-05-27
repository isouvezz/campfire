import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isLectureModerator } from '@campfire/shared';
import { parseUserId } from '@/lib/livekit-identity';

export async function requireInstructor(classId: string) {
  const session = await auth();
  if (!session?.user) {
    return { error: NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 }) };
  }
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });
  const isAdmin = session.user.role === 'ADMIN';
  const isInstructor = isLectureModerator(enrollment?.role);
  if (!isAdmin && !isInstructor) {
    return { error: NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Instructor only' } }, { status: 403 }) };
  }
  return { session };
}

/**
 * 모더레이션 액션(mute/remove/lower-hand) 권한 가드.
 * requireInstructor 통과 + target이 보호 대상(ADMIN/관리 역할)이면 거부.
 *
 * - 호출자 ADMIN: 모든 target OK (전체 통제 권한)
 * - 호출자 관리 역할(강사·보조강사·매니저): target이 같은 클래스 관리 역할이거나 globalRole=ADMIN이면 거부
 * - 자기 자신을 target으로 하는 건 의미 없지만 차단도 불필요
 *
 * 학생/멘토 호출자는 requireInstructor에서 이미 차단됨.
 */
export async function requireModerationOver(classId: string, targetUserId: string) {
  const guard = await requireInstructor(classId);
  if (guard.error) return guard;

  // ADMIN은 모든 target 가능
  if (guard.session.user.role === 'ADMIN') return guard;

  // viewer identity(`userId:viewer-…`)에서 실제 userId 추출
  const actualUserId = parseUserId(targetUserId);

  // 자기 자신은 제한 없음
  if (actualUserId === guard.session.user.id) return guard;

  const target = await prisma.user.findUnique({
    where: { id: actualUserId },
    select: {
      globalRole: true,
      enrollments: { where: { classId }, select: { role: true } },
    },
  });

  if (!target) {
    // target이 없으면 다음 단계(LiveKit listParticipants 등)에서 자연 fail.
    return guard;
  }

  if (target.globalRole === 'ADMIN') {
    return { error: NextResponse.json({ error: { code: 'FORBIDDEN', message: '관리자는 모더레이션 대상이 될 수 없습니다' } }, { status: 403 }) };
  }
  const targetRole = target.enrollments[0]?.role;
  if (isLectureModerator(targetRole)) {
    return { error: NextResponse.json({ error: { code: 'FORBIDDEN', message: '강사·보조강사·매니저는 모더레이션 대상이 될 수 없습니다' } }, { status: 403 }) };
  }

  return guard;
}
