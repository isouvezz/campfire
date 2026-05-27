import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { canViewCaptures } from '@/lib/capture-access';

const SAFE = /^[A-Za-z0-9_-]{1,64}$/;

export async function GET(req: Request, { params }: { params: Promise<{ classId: string }> }): Promise<Response> {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, { status: 401 });
  const { classId } = await params;
  if (!(await canViewCaptures(session.user, classId))) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'x' } }, { status: 403 });
  }
  const jobId = new URL(req.url).searchParams.get('jobId');
  if (!jobId || !SAFE.test(jobId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'jobId required' } }, { status: 400 });
  }
  const captures = await prisma.capture.findMany({
    where: { classId, jobId },
    select: { fileKey: true, user: { select: { name: true } } },
  });
  if (captures.length === 0) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'no captures' } }, { status: 404 });
  }
  if (!env.oci.namespace || !env.oci.accessKey || !env.oci.secretKey) {
    return NextResponse.json({ error: { code: 'STORAGE_ERROR', message: 'OCI not configured' } }, { status: 500 });
  }

  // archiver는 CJS(`export =`) 모듈이라 정적 default import 시 번들에서 default 누락 경고 →
  // 동적 import의 .default로 함수를 가져온다(S3와 동일 패턴).
  const archiver = (await import('archiver')).default;
  const { S3Client, GetObjectCommand } = await import('@aws-sdk/client-s3');
  const s3 = new S3Client({
    region: 'us-east-1',
    endpoint: `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`,
    forcePathStyle: true,
    credentials: { accessKeyId: env.oci.accessKey, secretAccessKey: env.oci.secretKey },
  });

  const archive = archiver('zip', { zlib: { level: 5 } });
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      archive.on('data', (c: Buffer) => controller.enqueue(new Uint8Array(c)));
      archive.on('end', () => controller.close());
      archive.on('error', (e: Error) => controller.error(e));
      (async () => {
        let i = 0;
        for (const c of captures) {
          const obj = await s3.send(new GetObjectCommand({ Bucket: env.oci.bucket, Key: c.fileKey }));
          const bytes = await (obj.Body as { transformToByteArray: () => Promise<Uint8Array> }).transformToByteArray();
          archive.append(Buffer.from(bytes), { name: `${String(++i).padStart(2, '0')}_${c.user.name}.jpg` });
        }
        await archive.finalize();
      })().catch((e: unknown) => controller.error(e));
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${jobId}.zip"`,
    },
  });
}
