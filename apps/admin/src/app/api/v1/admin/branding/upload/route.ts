import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { randomUUID } from 'crypto';
import { withErrorHandler } from '@/lib/api-error';
import { getOciS3, OCI_BUCKET } from '@/lib/oci-s3';
import { PutObjectCommand } from '@aws-sdk/client-s3';

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const MAX_BYTES = 2 * 1024 * 1024;

// OCI 사용 여부는 namespace + access/secret 모두 설정된 경우에만 true.
const USE_OCI = !!(
  process.env['OCI_STORAGE_NAMESPACE'] &&
  process.env['OCI_STORAGE_ACCESS_KEY'] &&
  process.env['OCI_STORAGE_SECRET_KEY']
);

export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: 'admin only' } },
      { status: 403 },
    );
  }

  const form = await req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'file 필요' } },
      { status: 400 },
    );
  }
  if (!ALLOWED_MIME.has(file.type)) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: 'jpg/png/webp만 허용' } },
      { status: 400 },
    );
  }
  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.byteLength > MAX_BYTES) {
    return NextResponse.json(
      { error: { code: 'BAD_REQUEST', message: '2MB 초과' } },
      { status: 400 },
    );
  }

  const ext = MIME_TO_EXT[file.type];
  const filename = `${randomUUID()}.${ext}`;
  const key = `platform-branding/${filename}`;

  let url: string;
  if (USE_OCI) {
    const s3 = getOciS3();
    await s3.send(
      new PutObjectCommand({
        Bucket: OCI_BUCKET,
        Key: key,
        Body: buffer,
        ContentType: file.type,
      }),
    );
    const namespace = process.env['OCI_STORAGE_NAMESPACE'];
    const region = process.env['OCI_STORAGE_REGION'] ?? 'ap-seoul-1';
    url = `https://objectstorage.${region}.oraclecloud.com/n/${namespace}/b/${OCI_BUCKET}/o/${encodeURIComponent(key)}`;
  } else {
    const { writeFile, mkdir } = await import('fs/promises');
    const { join } = await import('path');
    const uploadDir = join(process.cwd(), 'public', 'uploads', 'platform-branding');
    await mkdir(uploadDir, { recursive: true });
    await writeFile(join(uploadDir, filename), buffer);
    url = `/uploads/platform-branding/${filename}`;
  }

  return NextResponse.json({ data: { url } });
});
