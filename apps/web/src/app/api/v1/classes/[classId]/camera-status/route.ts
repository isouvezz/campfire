import { NextResponse } from 'next/server';
import { RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';
import { parseUserId } from '@/lib/livekit-identity';

/**
 * GET /api/v1/classes/:classId/camera-status (매니저+/ADMIN)
 * 현재 강의룸 참가자의 카메라 ON/OFF 실시간 조회 + OFF 경과초(CameraState 기반).
 * 멀티디바이스: userId의 여러 identity 중 하나라도 카메라 ON이면 ON.
 */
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

  let apiKey: string;
  let apiSecret: string;
  try {
    apiKey = env.livekit.apiKey();
    apiSecret = env.livekit.apiSecret();
  } catch {
    return NextResponse.json({ error: { code: 'SERVER_ERROR', message: 'LiveKit not configured' } }, { status: 500 });
  }
  const host = env.livekit.host ?? 'http://livekit:7880';
  const svc = new RoomServiceClient(host, apiKey, apiSecret);

  let cameraByUser = new Map<string, boolean>();
  try {
    const participants = await svc.listParticipants(`class-${classId}`);
    for (const p of participants) {
      const userId = parseUserId(p.identity);
      const on = (p.tracks ?? []).some((t) => t.source === TrackSource.CAMERA && !t.muted);
      cameraByUser.set(userId, (cameraByUser.get(userId) ?? false) || on);
    }
  } catch {
    cameraByUser = new Map(); // 빈 룸
  }

  const allIds = [...cameraByUser.keys()];
  if (allIds.length === 0) return NextResponse.json({ data: [] });

  // 교육생(STUDENT/MENTOR)만 표시 — 모니터링 대상과 동일 범위(강사/매니저/조교 제외).
  const studentEnrollments = await prisma.enrollment.findMany({
    where: { classId, userId: { in: allIds }, role: { in: ['STUDENT', 'MENTOR'] } },
    select: { userId: true },
  });
  const userIds = studentEnrollments.map((e) => e.userId);
  if (userIds.length === 0) return NextResponse.json({ data: [] });

  const [users, states] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, avatarUrl: true } }),
    prisma.cameraState.findMany({ where: { classId, userId: { in: userIds } }, select: { userId: true, lastOffAt: true } }),
  ]);
  const userMap = new Map(users.map((u) => [u.id, u]));
  const offAtMap = new Map(states.map((s) => [s.userId, s.lastOffAt]));
  const now = Date.now();

  const data = userIds.map((userId) => {
    const isOn = cameraByUser.get(userId) ?? false;
    const lastOffAt = offAtMap.get(userId);
    const offSec = !isOn && lastOffAt ? Math.max(0, Math.floor((now - lastOffAt.getTime()) / 1000)) : null;
    const u = userMap.get(userId);
    return { userId, name: u?.name ?? '사용자', avatarUrl: u?.avatarUrl ?? null, isOn, offSec };
  }).sort((a, b) => Number(a.isOn) - Number(b.isOn)); // OFF 먼저

  return NextResponse.json({ data });
});
