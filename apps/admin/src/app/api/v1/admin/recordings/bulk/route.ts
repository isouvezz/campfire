import { NextRequest, NextResponse } from 'next/server';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';
import { prisma } from '@/lib/prisma';
import { logAudit } from '@/lib/audit';
import { rateLimit } from '@/lib/rate-limit';
import { getOciS3, OCI_BUCKET } from '@/lib/oci-s3';

type DeleteResult = {
  id: string;
  ok: boolean;
  error?: string;
};

/**
 * 녹화 일괄 삭제. 각 녹화에 대해 S3 객체 + DB row + audit log 처리.
 * 일부 실패해도 다른 항목 계속 진행. 결과는 per-item 반환.
 */
export const POST = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  // Rate limit: 3 bulk ops per minute per IP
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown';
  if (!rateLimit(ip, 3, 60_000)) {
    return NextResponse.json(
      { error: { code: 'RATE_LIMITED', message: 'Too many bulk requests. Try again later.' } },
      { status: 429 },
    );
  }

  const body = await req.json() as { ids?: unknown };
  const { ids } = body;

  if (
    !Array.isArray(ids) ||
    ids.length === 0 ||
    ids.length > 100 ||
    ids.some((id: unknown) => typeof id !== 'string' || id.length === 0)
  ) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'ids는 1~100개 string 배열이어야 합니다' } },
      { status: 400 },
    );
  }

  const validIds = ids as string[];
  const recordings = await prisma.recording.findMany({ where: { id: { in: validIds } } });
  const found = new Set(recordings.map((r) => r.id));
  const missing = validIds.filter((id) => !found.has(id));

  const s3 = getOciS3();
  const results: DeleteResult[] = [];

  // S3 deletes — sequential to avoid rate limit (대량 삭제 가정 — 100건이면 ~3초)
  for (const r of recordings) {
    try {
      if (r.fileKey) {
        await s3.send(new DeleteObjectCommand({ Bucket: OCI_BUCKET, Key: r.fileKey }));
      }
      await prisma.recording.delete({ where: { id: r.id } });
      await logAudit({
        userId: session.user.id,
        action: 'recording.bulk-delete',
        details: {
          recordingId: r.id,
          fileKey: r.fileKey ?? null,
          classId: r.classId,
          sizeBytes: r.fileSize !== null ? Number(r.fileSize) : null,
        },
      });
      results.push({ id: r.id, ok: true });
    } catch (err) {
      results.push({
        id: r.id,
        ok: false,
        error: err instanceof Error ? err.message : 'unknown error',
      });
    }
  }

  // missing ids도 결과에 포함 (사용자에게 명확하게)
  for (const id of missing) {
    results.push({ id, ok: false, error: 'NOT_FOUND' });
  }

  const successCount = results.filter((r) => r.ok).length;
  const failCount = results.length - successCount;

  return NextResponse.json({
    data: {
      total: results.length,
      success: successCount,
      failed: failCount,
      results,
    },
  });
});
