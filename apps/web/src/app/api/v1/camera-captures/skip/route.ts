import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { hasCameraClaim } from '@/lib/camera-claim';

const SAFE_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
const REASONS = ['CAMERA_OFF', 'CAPTURE_FAILED', 'UPLOAD_FAILED'] as const;
type Reason = (typeof REASONS)[number];

export async function POST(req: Request): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  let body: { jobId?: unknown; classId?: unknown; reason?: unknown };
  try { body = await req.json(); } catch {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'json required' } }, { status: 400 });
  }
  const { jobId, classId, reason } = body;
  if (typeof jobId !== 'string' || !SAFE_SEGMENT.test(jobId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid jobId' } }, { status: 400 });
  }
  if (typeof classId !== 'string' || !SAFE_SEGMENT.test(classId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid classId' } }, { status: 400 });
  }
  if (typeof reason !== 'string' || !REASONS.includes(reason as Reason)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid reason' } }, { status: 400 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { userId: true },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const captured = await prisma.capture.findUnique({
    where: { userId_jobId: { userId: session.user.id, jobId } },
    select: { id: true },
  });
  if (captured) return NextResponse.json({ data: { dedupe: true } }, { status: 200 });

  // 이 유저의 다른(또는 본인) 기기가 '카메라 켜짐'을 클레임했으면 skip을 기록하지 않는다.
  // status는 claim을 보고 모달을 억제하지만 skip route는 안 봤던 비대칭 때문에, ON 기기 업로드 실패나
  // OFF 기기 억제 실패 시 "카메라 켜져 있었는데 미캡쳐(skip)"로 오집계되고 orphan skip이 남던 것 차단.
  if (await hasCameraClaim(session.user.id, jobId)) {
    return NextResponse.json({ data: { claimed: true } }, { status: 200 });
  }

  const existing = await prisma.captureSkip.findUnique({
    where: { userId_jobId: { userId: session.user.id, jobId } },
    select: { id: true },
  });
  if (existing) return NextResponse.json({ data: { id: existing.id, dedupe: true } }, { status: 200 });

  const skip = await prisma.captureSkip.create({
    data: { userId: session.user.id, classId, jobId, capturedAt: new Date(), reason: reason as Reason },
    select: { id: true },
  });
  return NextResponse.json({ data: { id: skip.id } }, { status: 201 });
}
