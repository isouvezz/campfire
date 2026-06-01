/**
 * 카메라 자동 캡쳐 수신 — 서버 trigger에 응답한 클라이언트가 jpeg blob을 multipart로 POST.
 * 인증 + enrollment 검증 + dedupe + OCI 업로드 + Capture row insert.
 *
 * spec: docs/superpowers/specs/2026-05-20-camera-captures.md
 */
import { NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { parseFaceBox } from '@/features/camera/lib/face-detect-lib';
import { isCaptureActiveNow, type CaptureScheduleRule, type CaptureExclusion } from '@campfire/shared';

const MAX_IMAGE_BYTES = 2_000_000; // 2 MB 안전 cap (원본 1080p jpeg는 보통 ~300KB)

function kstFormat(date: Date): { ymd: string; hhmm: string } {
  const kst = new Date(date.getTime() + 9 * 60 * 60 * 1000); // UTC → KST
  const ymd = kst.toISOString().slice(0, 10);            // YYYY-MM-DD
  const hhmm = kst.toISOString().slice(11, 16).replace(':', ''); // HHMM
  return { ymd, hhmm };
}

async function uploadToOci(buffer: Buffer, key: string): Promise<void> {
  if (!env.oci.namespace || !env.oci.accessKey || !env.oci.secretKey) {
    throw new Error('OCI storage not configured');
  }
  const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');
  const endpoint = `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`;
  const s3 = new S3Client({
    region: 'us-east-1',
    endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: env.oci.accessKey,
      secretAccessKey: env.oci.secretKey,
    },
  });
  await s3.send(new PutObjectCommand({
    Bucket: env.oci.bucket,
    Key: key,
    Body: buffer,
    ContentType: 'image/jpeg',
  }));
}

export async function POST(req: Request): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'multipart required' } }, { status: 400 });
  }

  const jobId = formData.get('jobId');
  const classId = formData.get('classId');
  const image = formData.get('image');
  // path traversal 방지 — S3 key 에 그대로 interpolated 되므로 ../, /, : 등 차단.
  const SAFE_SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;
  if (typeof jobId !== 'string' || !SAFE_SEGMENT.test(jobId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid jobId' } }, { status: 400 });
  }
  if (typeof classId !== 'string' || !SAFE_SEGMENT.test(classId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid classId' } }, { status: 400 });
  }
  if (!(image instanceof File)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'image file required' } }, { status: 400 });
  }
  if (image.size > MAX_IMAGE_BYTES) {
    return NextResponse.json({ error: { code: 'PAYLOAD_TOO_LARGE', message: `image > ${MAX_IMAGE_BYTES} bytes` } }, { status: 413 });
  }

  // enrollment 검증 — 사용자가 해당 class에 등록되어 있어야
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { userId: true },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  // 클래스 캡쳐 비활성 또는 현재 스케줄 창 밖이면 거부(클라 게이팅 우회 방지)
  const cls = await prisma.class.findUnique({
    where: { id: classId },
    select: {
      cameraCaptureEnabled: true,
      cameraCaptureSchedule: true,
      cameraCaptureExcludeHolidays: true,
      cameraCaptureManualHolidays: true,
    },
  });
  const active = !!cls?.cameraCaptureEnabled && isCaptureActiveNow(
    (cls?.cameraCaptureSchedule ?? []) as unknown as CaptureScheduleRule[],
    !!cls?.cameraCaptureExcludeHolidays,
    (cls?.cameraCaptureManualHolidays ?? []) as unknown as (string | CaptureExclusion)[],
    new Date(),
  );
  if (!active) {
    return NextResponse.json({ error: { code: 'CAPTURE_DISABLED', message: 'Camera capture not active for this class' } }, { status: 403 });
  }

  // dedupe — 같은 (userId, jobId) 중복 응답 (multi-tab) 방지
  const existing = await prisma.capture.findUnique({
    where: { userId_jobId: { userId: session.user.id, jobId } },
    select: { id: true },
  });
  if (existing) {
    return NextResponse.json({ data: { id: existing.id, dedupe: true } }, { status: 200 });
  }

  // OCI 업로드 — 경로는 KST 기준 (Jitsi 패턴과 일관)
  const now = new Date();
  const { ymd, hhmm } = kstFormat(now);
  const fileKey = `captures/${classId}/${ymd}/${hhmm}/${session.user.id}.jpg`;

  const buffer = Buffer.from(await image.arrayBuffer());
  try {
    await uploadToOci(buffer, fileKey);
  } catch (err) {
    console.error('[camera-captures] OCI upload failed', { fileKey, err });
    return NextResponse.json({ error: { code: 'STORAGE_ERROR', message: 'upload failed' } }, { status: 500 });
  }

  const rawConfidence = formData.get('faceConfidence');
  const parsedConfidence = typeof rawConfidence === 'string' ? Number(rawConfidence) : NaN;
  const faceConfidence = Number.isFinite(parsedConfidence) && parsedConfidence >= 0 && parsedConfidence <= 1
    ? parsedConfidence
    : null;
  const rawBox = formData.get('faceBox');
  const faceBox = typeof rawBox === 'string' ? parseFaceBox(rawBox) : null;

  const capture = await prisma.capture.create({
    data: {
      userId: session.user.id,
      classId,
      capturedAt: now,
      fileKey,
      fileSize: BigInt(image.size),
      jobId,
      faceConfidence,
      faceBox: faceBox === null ? Prisma.JsonNull : (faceBox as unknown as Prisma.InputJsonValue),
    },
    select: { id: true },
  });

  return NextResponse.json({ data: { id: capture.id, fileKey } }, { status: 201 });
}
