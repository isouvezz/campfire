import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canAccessMonitorClips } from '@/lib/monitor-clip-access';
import { emitMonitorClipRequest } from '@/lib/socket-emitter';
import { isUserOnline } from '@/lib/monitor-clip-presence';

export async function POST(req: Request): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  let body: { targetUserId?: unknown; classId?: unknown };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'json required' } }, { status: 400 });
  }
  const targetUserId = body.targetUserId;
  const classId = body.classId;
  if (typeof targetUserId !== 'string' || typeof classId !== 'string' || !targetUserId || !classId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'targetUserId, classId required' } }, { status: 400 });
  }
  if (targetUserId === session.user.id) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'cannot target self' } }, { status: 400 });
  }

  // 요청자 권한 — ADMIN 또는 해당 클래스 management role
  const allowed = await canAccessMonitorClips({ id: session.user.id, role: session.user.role }, classId);
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a manager of this class' } }, { status: 403 });
  }

  // 클래스의 카메라 자동 캡쳐가 켜져 있을 때만 온디맨드 모니터 클립 허용(설정 연동).
  const cls = await prisma.class.findUnique({ where: { id: classId }, select: { cameraCaptureEnabled: true } });
  if (!cls?.cameraCaptureEnabled) {
    return NextResponse.json({ error: { code: 'CAPTURE_DISABLED', message: 'Camera capture is disabled for this class' } }, { status: 403 });
  }

  // 대상이 같은 클래스 수강생인지 검증
  const target = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: targetUserId, classId } },
    select: { userId: true },
  });
  if (!target) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Target not enrolled in class' } }, { status: 404 });
  }

  // 서버 권위 라이브니스 — 대상의 실시간 소켓 접속 확인. presence stale(최대 90초)로 인한 헛요청·
  // 15초 타임아웃 실패를 방지한다. api 미응답(null) 시엔 막지 않고 진행(best-effort).
  if ((await isUserOnline(targetUserId)) === false) {
    return NextResponse.json({ error: { code: 'TARGET_OFFLINE', message: 'Target is not connected' } }, { status: 409 });
  }

  const clip = await prisma.monitorClip.create({
    data: { requestedById: session.user.id, userId: targetUserId, classId, status: 'PENDING' },
    select: { id: true },
  });

  try {
    await emitMonitorClipRequest(targetUserId, {
      requestId: clip.id, classId, requestedById: session.user.id, requestedAt: Date.now(),
    });
  } catch (err) {
    console.error('[monitor-clips] emit request failed', err);
    await prisma.monitorClip.update({ where: { id: clip.id }, data: { status: 'FAILED' } });
    return NextResponse.json({ error: { code: 'EMIT_FAILED', message: 'could not reach target' } }, { status: 502 });
  }

  return NextResponse.json({ data: { requestId: clip.id } }, { status: 201 });
}
