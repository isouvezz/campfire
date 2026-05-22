import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';

/**
 * GET /api/v1/classes/:classId/camera-status (매니저+/ADMIN)
 * 교육생 카메라 현황 — CameraState(캡쳐/off-report로 갱신되는 last-known) 기반.
 * lastSeenAt이 stale(2 capture interval 초과)이면 'offline'(미상).
 *
 * v2: LiveKit 폴링 → 캡쳐 흐름 기반. spec: docs/superpowers/specs/2026-05-22-camera-status-monitoring-v2.md
 */
// 캡쳐 주기(camera-capture-trigger, 약 10분)의 2배 — 이 이상 신호 없으면 오프라인/미상.
const STALE_MS = 20 * 60 * 1000;

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const { classId } = await params;

  if (session.user.role !== 'ADMIN') {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id, classId } },
      select: { role: true },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }

  // 교육생(STUDENT/MENTOR)만 대상. CameraState row가 있는(=한 번이라도 캡쳐/보고된) 교육생 표시.
  const states = await prisma.cameraState.findMany({
    where: {
      classId,
      user: { enrollments: { some: { classId, role: { in: ['STUDENT', 'MENTOR'] } } } },
    },
    select: {
      userId: true, isOn: true, lastSeenAt: true,
      user: { select: { name: true, avatarUrl: true } },
    },
  });

  const now = Date.now();
  const data = states.map((s) => {
    const seenMs = s.lastSeenAt ? s.lastSeenAt.getTime() : 0;
    const stale = !s.lastSeenAt || now - seenMs > STALE_MS;
    const status: 'on' | 'off' | 'offline' = stale ? 'offline' : (s.isOn ? 'on' : 'off');
    return {
      userId: s.userId,
      name: s.user.name,
      avatarUrl: s.user.avatarUrl,
      status,
      lastSeenAt: s.lastSeenAt ? s.lastSeenAt.toISOString() : null,
    };
  }).sort((a, b) => {
    // OFF 먼저, 그 다음 offline, on 마지막
    const rank = (st: string) => (st === 'off' ? 0 : st === 'offline' ? 1 : 2);
    return rank(a.status) - rank(b.status);
  });

  return NextResponse.json({ data });
});
