/**
 * 카메라 OFF 보고 — 캡쳐 요청에 OFF(userEnabled=false)인 교육생이 호출.
 * 즉시 알림하지 않고 CameraOffReport 버퍼에 기록만 한다. 다음 capture-trigger의 resolve가
 * 같은 jobId Capture 없는 row만 골라 알림(race-safe). camera-captures POST의 검증 패턴 미러.
 *
 * spec: docs/superpowers/specs/2026-05-22-camera-status-monitoring-v2.md
 */
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const SAFE_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;

export async function POST(req: Request): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  let body: { classId?: unknown; jobId?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'json required' } }, { status: 400 });
  }
  const { classId, jobId } = body;
  if (typeof classId !== 'string' || !SAFE_SEGMENT.test(classId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid classId' } }, { status: 400 });
  }
  if (typeof jobId !== 'string' || !SAFE_SEGMENT.test(jobId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid jobId' } }, { status: 400 });
  }

  // 교육생(STUDENT/MENTOR)만 대상 — 강사/매니저/조교는 무시(정상 응답).
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { role: true },
  });
  if (!enrollment || (enrollment.role !== 'STUDENT' && enrollment.role !== 'MENTOR')) {
    return NextResponse.json({ data: { ignored: 'not-target' } });
  }

  // 기능 비활성 클래스면 무시.
  const config = await prisma.cameraAlertConfig.findUnique({ where: { classId }, select: { enabled: true } });
  if (!config?.enabled) {
    return NextResponse.json({ data: { ignored: 'disabled' } });
  }

  const now = new Date();
  // OFF 보고 버퍼 기록 (unique userId,jobId = idempotent — 멀티탭 중복 무시). 알림은 resolve에서.
  await prisma.cameraOffReport.upsert({
    where: { userId_jobId: { userId: session.user.id, jobId } },
    create: { classId, userId: session.user.id, jobId },
    update: { classId },
  });
  // 현황 표시용 last-known OFF.
  await prisma.cameraState.upsert({
    where: { classId_userId: { classId, userId: session.user.id } },
    create: { classId, userId: session.user.id, isOn: false, lastSeenAt: now },
    update: { isOn: false, lastSeenAt: now },
  });

  return NextResponse.json({ data: { ok: true } });
}
