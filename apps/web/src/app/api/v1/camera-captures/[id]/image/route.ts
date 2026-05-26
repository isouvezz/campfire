import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { canViewCaptures } from '@/lib/capture-access';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { id } = await params;
  const capture = await prisma.capture.findUnique({ where: { id }, select: { classId: true, fileKey: true } });
  if (!capture) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'capture not found' } }, { status: 404 });
  }
  if (!(await canViewCaptures(session.user, capture.classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No access' } }, { status: 403 });
  }
  if (!env.oci.namespace || !env.oci.accessKey || !env.oci.secretKey) {
    return NextResponse.json({ error: { code: 'STORAGE_ERROR', message: 'OCI not configured' } }, { status: 500 });
  }
  const { S3Client, GetObjectCommand } = await import('@aws-sdk/client-s3');
  const s3 = new S3Client({
    region: 'us-east-1',
    endpoint: `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`,
    forcePathStyle: true,
    credentials: { accessKeyId: env.oci.accessKey, secretAccessKey: env.oci.secretKey },
  });
  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket: env.oci.bucket, Key: capture.fileKey }));
    const bytes = await (obj.Body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray();
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=300' },
    });
  } catch {
    return NextResponse.json({ error: { code: 'STORAGE_ERROR', message: 'fetch failed' } }, { status: 502 });
  }
}
