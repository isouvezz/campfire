import { NextRequest, NextResponse } from 'next/server';
import { S3Client, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { auth } from '@/lib/auth';
import { withErrorHandler } from '@/lib/api-error';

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

type RouteContext = { params: Promise<{ key: string }> };

export const GET = withErrorHandler(async (_req: NextRequest, ctx: RouteContext) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const { key } = await ctx.params;
  const objectKey = decodeURIComponent(key);

  // Path traversal prevention
  if (objectKey.includes('..') || objectKey.startsWith('/')) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'Invalid key' } }, { status: 400 });
  }

  // Ensure key is within recordings prefix
  if (!objectKey.startsWith('recordings/')) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'Invalid recording key' } }, { status: 400 });
  }

  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: objectKey,
  });

  const url = await getSignedUrl(s3, command, { expiresIn: 900 });

  return NextResponse.json({ data: { url, expiresIn: 900 } });
});
