import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { randomUUID } from 'crypto';
import { withErrorHandler } from '@/lib/api-error';

const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25MB

const ALLOWED_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp',
  'application/pdf',
  'text/plain', 'text/csv',
  'application/json',
  'application/zip', 'application/gzip', 'application/x-zip-compressed',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp',
  'application/pdf': 'pdf', 'text/plain': 'txt', 'text/csv': 'csv', 'application/json': 'json',
  'application/zip': 'zip', 'application/x-zip-compressed': 'zip', 'application/gzip': 'gz',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
};

// OCI Object Storage 설정
const OCI_NAMESPACE = process.env['OCI_STORAGE_NAMESPACE'] ?? '';
const OCI_BUCKET = process.env['OCI_STORAGE_BUCKET'] ?? 'campfire-uploads';
const OCI_REGION = process.env['OCI_STORAGE_REGION'] ?? process.env['OCI_REGION'] ?? 'ap-chuncheon-1';
const OCI_ACCESS_KEY = process.env['OCI_STORAGE_ACCESS_KEY'] ?? '';
const OCI_SECRET_KEY = process.env['OCI_STORAGE_SECRET_KEY'] ?? '';
const USE_OCI_STORAGE = !!(OCI_NAMESPACE && OCI_ACCESS_KEY && OCI_SECRET_KEY);

async function uploadToOci(buffer: Buffer, key: string, contentType: string): Promise<string> {
  const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');

  const endpoint = `https://${OCI_NAMESPACE}.compat.objectstorage.${OCI_REGION}.oraclecloud.com`;

  const s3 = new S3Client({
    region: 'us-east-1', // OCI S3 호환은 리전 무관 — endpoint가 결정
    endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: OCI_ACCESS_KEY,
      secretAccessKey: OCI_SECRET_KEY,
    },
  });

  await s3.send(new PutObjectCommand({
    Bucket: OCI_BUCKET,
    Key: key,
    Body: buffer,
    ContentType: contentType,
  }));

  // Public URL (bucket access_type = ObjectReadWithoutList)
  return `https://objectstorage.${OCI_REGION}.oraclecloud.com/n/${OCI_NAMESPACE}/b/${OCI_BUCKET}/o/${encodeURIComponent(key)}`;
}

async function uploadToLocal(buffer: Buffer, storedName: string): Promise<string> {
  const { writeFile, mkdir } = await import('fs/promises');
  const { join } = await import('path');

  const uploadDir = join(process.cwd(), 'public', 'uploads');
  await mkdir(uploadDir, { recursive: true });
  await writeFile(join(uploadDir, storedName), buffer);
  return `/uploads/${storedName}`;
}

export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const formData = await req.formData();
  const file = formData.get('file') as File | null;

  if (!file) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '파일이 없습니다' } }, { status: 400 });
  }

  if (file.size > MAX_FILE_SIZE) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '파일 크기가 25MB를 초과합니다' } }, { status: 400 });
  }

  if (!ALLOWED_TYPES.has(file.type)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: `지원하지 않는 파일 형식입니다 (${file.type})` } }, { status: 400 });
  }

  const ext = MIME_TO_EXT[file.type];
  if (!ext) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '파일 확장자를 결정할 수 없습니다' } }, { status: 400 });
  }

  const storedName = `${randomUUID()}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  let url: string;
  if (USE_OCI_STORAGE) {
    url = await uploadToOci(buffer, storedName, file.type);
  } else {
    url = await uploadToLocal(buffer, storedName);
  }

  return NextResponse.json({
    data: {
      fileName: String(file.name).slice(0, 255),
      fileSize: file.size,
      mimeType: file.type,
      url,
    },
  }, { status: 201 });
});
