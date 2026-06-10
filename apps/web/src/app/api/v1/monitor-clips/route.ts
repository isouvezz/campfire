import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { emitMonitorClipReady } from '@/lib/socket-emitter';
import { monitorClipKey, MONITOR_CLIP_MAX_BYTES } from '@campfire/shared';

// 녹화 컨테이너 — 데스크톱/안드로이드=webm, iOS WKWebView=mp4. 둘만 허용.
const ALLOWED_CLIP_MIME = new Set(['video/webm', 'video/mp4']);
const INT4_MAX = 2_147_483_647;

async function uploadClipToOci(buffer: Buffer, key: string, contentType: string): Promise<void> {
  if (!env.oci.namespace || !env.oci.accessKey || !env.oci.secretKey) {
    throw new Error('OCI storage not configured');
  }
  const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');
  const endpoint = `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`;
  const s3 = new S3Client({
    region: 'us-east-1', endpoint, forcePathStyle: true,
    credentials: { accessKeyId: env.oci.accessKey, secretAccessKey: env.oci.secretKey },
  });
  await s3.send(new PutObjectCommand({ Bucket: env.oci.bucket, Key: key, Body: buffer, ContentType: contentType }));
}

export async function POST(req: Request): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  let formData: FormData;
  try { formData = await req.formData(); } catch {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'multipart required' } }, { status: 400 });
  }
  const requestId = formData.get('requestId');
  const clip = formData.get('clip');
  const rawDuration = formData.get('durationMs');
  const rawMime = formData.get('mimeType');
  const SAFE_ID = /^[A-Za-z0-9-]{1,64}$/;
  if (typeof requestId !== 'string' || !SAFE_ID.test(requestId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid requestId' } }, { status: 400 });
  }
  if (!(clip instanceof File)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'clip file required' } }, { status: 400 });
  }
  if (clip.size > MONITOR_CLIP_MAX_BYTES) {
    return NextResponse.json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'clip too large' } }, { status: 413 });
  }
  // 컨테이너 타입 — 화이트리스트 외(또는 누락)는 webm으로 폴백.
  const baseMime = typeof rawMime === 'string' ? (rawMime.split(';')[0] ?? '').trim() : '';
  const contentType = ALLOWED_CLIP_MIME.has(baseMime) ? baseMime : 'video/webm';

  // PENDING row 존재 + 본인이 대상 + 아직 미완료 검증(빠른 거부)
  const row = await prisma.monitorClip.findUnique({
    where: { id: requestId },
    select: { id: true, userId: true, classId: true, requestedById: true, status: true },
  });
  if (!row || row.userId !== session.user.id) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'no matching request' } }, { status: 403 });
  }
  if (row.status !== 'PENDING') {
    return NextResponse.json({ data: { dedupe: true } }, { status: 200 });
  }

  const now = new Date();
  const fileKey = monitorClipKey(row.classId, row.userId, row.id, now);
  const buffer = Buffer.from(await clip.arrayBuffer());
  try {
    await uploadClipToOci(buffer, fileKey, contentType);
  } catch (err) {
    console.error('[monitor-clips] OCI upload failed', { fileKey, err });
    // status==='PENDING'일 때만 FAILED 전이 — 동시 업로드가 이미 READY로 만든 행을 덮어쓰지 않음.
    const failed = await prisma.monitorClip.updateMany({ where: { id: row.id, status: 'PENDING' }, data: { status: 'FAILED' } });
    if (failed.count === 1) void emitMonitorClipReady(row.requestedById, { requestId: row.id, status: 'FAILED' });
    return NextResponse.json({ error: { code: 'STORAGE_ERROR', message: 'upload failed' } }, { status: 500 });
  }

  const durationMs = typeof rawDuration === 'string' && Number.isFinite(Number(rawDuration))
    ? Math.min(Math.max(0, Math.round(Number(rawDuration))), INT4_MAX)
    : null;
  // 원자적 클레임 — 동시(멀티탭/디바이스·소켓 리플레이) 업로드 중 하나만 READY 전이·통지.
  const claimed = await prisma.monitorClip.updateMany({
    where: { id: row.id, status: 'PENDING' },
    data: { status: 'READY', fileKey, fileSize: BigInt(clip.size), durationMs, mimeType: contentType },
  });
  if (claimed.count === 0) {
    return NextResponse.json({ data: { id: row.id, dedupe: true } }, { status: 200 });
  }
  void emitMonitorClipReady(row.requestedById, { requestId: row.id, status: 'READY' });

  return NextResponse.json({ data: { id: row.id } }, { status: 201 });
}
