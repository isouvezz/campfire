import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { canAccessMonitorClips } from '@/lib/monitor-clip-access';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<NextResponse> {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { id } = await params;
  const row = await prisma.monitorClip.findUnique({
    where: { id }, select: { classId: true, fileKey: true, status: true, mimeType: true },
  });
  if (!row || row.status !== 'READY' || !row.fileKey) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'clip not ready' } }, { status: 404 });
  }
  const allowed = await canAccessMonitorClips({ id: session.user.id, role: session.user.role }, row.classId);
  if (!allowed) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'no access' } }, { status: 403 });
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
    const obj = await s3.send(new GetObjectCommand({ Bucket: env.oci.bucket, Key: row.fileKey }));
    const bytes = await (obj.Body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray();
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        'Content-Type': row.mimeType ?? 'video/webm', // 녹화 컨테이너 그대로(iOS=mp4) 서빙
        'Content-Length': String(bytes.byteLength),
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch {
    return NextResponse.json({ error: { code: 'STORAGE_ERROR', message: 'fetch failed' } }, { status: 502 });
  }
}
