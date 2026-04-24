import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { writeFile, mkdir } from 'fs/promises';
import { join } from 'path';
import { randomUUID } from 'crypto';
import { withErrorHandler } from '@/lib/api-error';

const MAX_FILE_SIZE = 25 * 1024 * 1024; // 25MB
const UPLOAD_DIR = join(process.cwd(), 'public', 'uploads');

const ALLOWED_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/gif', 'image/webp',
  // SVG 제외 — XSS 위험 (내장 스크립트 실행 가능)
  'application/pdf',
  'text/plain', 'text/csv',
  'application/json',
  'application/zip', 'application/gzip', 'application/x-zip-compressed',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

// MIME → 확장자 매핑 (폴백 없이 이 목록에 없으면 거부)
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

  await mkdir(UPLOAD_DIR, { recursive: true });
  const buffer = Buffer.from(await file.arrayBuffer());
  await writeFile(join(UPLOAD_DIR, storedName), buffer);

  const url = `/uploads/${storedName}`;

  return NextResponse.json({
    data: {
      fileName: String(file.name).slice(0, 255),
      fileSize: file.size,
      mimeType: file.type,
      url,
    },
  }, { status: 201 });
});
