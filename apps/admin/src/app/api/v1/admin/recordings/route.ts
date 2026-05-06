import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { prisma } from '@/lib/prisma';
import { Prisma } from '@prisma/client';

/**
 * 녹화 목록 — DB 기반. spec 2026-05-06-auto-recording 참조.
 * webhook이 egress_started → upsert / _ended → update로 fileKey/duration 채움.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const url = req.nextUrl;
  const classId = url.searchParams.get('classId');
  const status = url.searchParams.get('status');
  const limit = Math.min(parseInt(url.searchParams.get('limit') ?? '50', 10) || 50, 200);
  const cursor = url.searchParams.get('cursor');

  const where: Prisma.RecordingWhereInput = {};
  if (classId && classId !== 'all') where.classId = classId;
  if (status) where.status = status as Prisma.RecordingWhereInput['status'];

  const rows = await prisma.recording.findMany({
    where,
    take: limit + 1,
    ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    orderBy: { startedAt: 'desc' },
    include: {
      class: { select: { id: true, name: true } },
    },
  });

  const hasMore = rows.length > limit;
  const items = (hasMore ? rows.slice(0, limit) : rows).map((r) => ({
    id: r.id,
    egressId: r.egressId,
    classId: r.classId,
    className: r.class.name,
    roomName: r.roomName,
    startedAt: r.startedAt.toISOString(),
    endedAt: r.endedAt?.toISOString() ?? null,
    durationMs: r.durationMs,
    fileKey: r.fileKey,
    fileSize: r.fileSize?.toString() ?? null,
    status: r.status,
    errorReason: r.errorReason,
    triggeredBy: r.triggeredBy,
  }));

  return NextResponse.json({
    data: {
      recordings: items,
      nextCursor: hasMore ? items[items.length - 1]?.id ?? null : null,
    },
  });
});

/**
 * 녹화 삭제 — DB row + S3 객체 둘 다 제거.
 * fileKey가 있으면 S3 삭제, 없으면 DB row만 제거 (실패한 녹화).
 */
export const DELETE = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const body = await req.json() as { id?: string };
  if (!body.id) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'id is required' } }, { status: 400 });
  }

  const recording = await prisma.recording.findUnique({ where: { id: body.id } });
  if (!recording) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Recording not found' } }, { status: 404 });
  }

  // S3 객체 삭제 (있으면)
  if (recording.fileKey) {
    const { S3Client, DeleteObjectCommand } = await import('@aws-sdk/client-s3');
    const s3 = new S3Client({
      region: process.env['OCI_STORAGE_REGION'] ?? 'ap-seoul-1',
      endpoint: `https://${process.env['OCI_STORAGE_NAMESPACE']}.compat.objectstorage.${process.env['OCI_STORAGE_REGION']}.oraclecloud.com`,
      credentials: {
        accessKeyId: process.env['OCI_STORAGE_ACCESS_KEY'] ?? '',
        secretAccessKey: process.env['OCI_STORAGE_SECRET_KEY'] ?? '',
      },
      forcePathStyle: true,
    });
    const bucket = process.env['OCI_STORAGE_BUCKET'] ?? 'campfire-uploads';
    try {
      await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: recording.fileKey }));
    } catch (err) {
      console.error('[admin/recordings DELETE] S3 delete failed', err);
      // S3 실패해도 DB row는 정리해서 stale 안 남김. audit으로 흔적 보존.
    }
  }

  await prisma.recording.delete({ where: { id: body.id } });

  await logAudit({
    userId: session.user.id,
    action: 'recording.delete',
    target: recording.fileKey ?? recording.id,
    details: { egressId: recording.egressId, classId: recording.classId },
  });

  return NextResponse.json({ data: { success: true } });
});
