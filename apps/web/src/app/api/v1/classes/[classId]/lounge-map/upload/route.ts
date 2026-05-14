import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { randomUUID } from 'crypto';
import { withErrorHandler } from '@/lib/api-error';
import { env } from '@/lib/env';
import { isManagementRole } from '@campfire/shared';

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MIME_TO_EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  // I6: path traversal guard
  if (!/^[a-z0-9-]{1,64}$/i.test(classId)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'invalid classId' } }, { status: 400 });
  }

  const isAdmin = (session.user as { id: string; role?: string }).role === 'ADMIN';

  if (!isAdmin) {
    const enrollment = await prisma.enrollment.findUnique({
      where: { userId_classId: { userId: session.user.id as string, classId } },
    });
    if (!enrollment || !isManagementRole(enrollment.role)) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'management+ 권한 필요' } }, { status: 403 });
    }
  }

  const form = await req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'file 필요' } }, { status: 400 });
  }
  if (!ALLOWED_MIME.has(file.type)) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'jpg/png/webp만 허용' } }, { status: 400 });
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.byteLength > MAX_BYTES) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: '5MB 초과' } }, { status: 400 });
  }

  const ext = MIME_TO_EXT[file.type] ?? 'png';
  const key = `class-lounge-map/${classId}/${randomUUID()}.${ext}`;

  const useOci = !!(env.oci.namespace && env.oci.accessKey && env.oci.secretKey);
  let url: string;

  if (useOci) {
    const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');
    const endpoint = `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`;
    const s3 = new S3Client({
      region: 'us-east-1',
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId: env.oci.accessKey, secretAccessKey: env.oci.secretKey },
    });
    await s3.send(new PutObjectCommand({ Bucket: env.oci.bucket, Key: key, Body: buffer, ContentType: file.type }));
    url = `https://objectstorage.${env.oci.region}.oraclecloud.com/n/${env.oci.namespace}/b/${env.oci.bucket}/o/${encodeURIComponent(key)}`;
  } else {
    const { writeFile, mkdir } = await import('fs/promises');
    const { join } = await import('path');
    const uploadDir = join(process.cwd(), 'public', 'uploads', 'class-lounge-map', classId);
    await mkdir(uploadDir, { recursive: true });
    const filename = `${randomUUID()}.${ext}`;
    await writeFile(join(uploadDir, filename), buffer);
    url = `/uploads/class-lounge-map/${classId}/${filename}`;
  }

  await prisma.class.update({
    where: { id: classId },
    data: { loungeMapCustom: url },
  });

  return NextResponse.json({ data: { url } });
});
