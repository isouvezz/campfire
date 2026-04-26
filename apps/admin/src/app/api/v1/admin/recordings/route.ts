import { NextRequest, NextResponse } from 'next/server';
import { S3Client, ListObjectsV2Command, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';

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

export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const url = req.nextUrl;
  const continuationToken = url.searchParams.get('continuationToken') ?? undefined;
  const maxKeys = Math.min(parseInt(url.searchParams.get('maxKeys') ?? '50', 10) || 50, 1000);

  const command = new ListObjectsV2Command({
    Bucket: bucket,
    Prefix: 'recordings/',
    MaxKeys: maxKeys,
    ContinuationToken: continuationToken,
  });

  const response = await s3.send(command);

  const recordings = (response.Contents ?? []).map((obj) => ({
    key: obj.Key,
    size: obj.Size,
    lastModified: obj.LastModified?.toISOString(),
  }));

  return NextResponse.json({
    data: {
      recordings,
      nextContinuationToken: response.NextContinuationToken ?? null,
      isTruncated: response.IsTruncated ?? false,
    },
  });
});

export const DELETE = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const body = await req.json() as { key: string };

  if (!body.key) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'key is required' } },
      { status: 400 },
    );
  }

  if (body.key.includes('..') || body.key.startsWith('/')) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'Invalid key' } },
      { status: 400 },
    );
  }

  if (!body.key.startsWith('recordings/')) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'Key must be under recordings/ prefix' } },
      { status: 400 },
    );
  }

  const command = new DeleteObjectCommand({
    Bucket: bucket,
    Key: body.key,
  });

  await s3.send(command);

  await logAudit({
    userId: session.user.id,
    action: 'recording.delete',
    target: body.key,
  });

  return NextResponse.json({ data: { success: true } });
});
