import { NextRequest, NextResponse } from 'next/server';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';
import { prisma } from '@/lib/prisma';
import { getOciS3, OCI_BUCKET } from '@/lib/oci-s3';

type RouteContext = { params: Promise<{ id: string }> };

// Recording.id → fileKey 조회 후 presigned URL 발급.
// 직접 S3 path 입력 경로 차단 — DB에 없는 객체는 다운 불가 (cutoff 후 잔여 객체 보호).
export const GET = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { id } = await ctx.params;

  const recording = await prisma.recording.findUnique({ where: { id } });
  if (!recording) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Recording not found' } }, { status: 404 });
  }
  if (!recording.fileKey) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: '파일이 아직 생성되지 않았습니다 (status=' + recording.status + ')' } },
      { status: 400 },
    );
  }

  const url = await getSignedUrl(
    getOciS3(),
    new GetObjectCommand({ Bucket: OCI_BUCKET, Key: recording.fileKey }),
    { expiresIn: 900 },
  );

  return NextResponse.json({ data: { url, expiresIn: 900 } });
});
