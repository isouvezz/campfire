import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canAccessMonitorClips } from '@/lib/monitor-clip-access';
import { emitMonitorClipRequest } from '@/lib/socket-emitter';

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
