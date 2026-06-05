import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { randomUUID } from 'crypto';
import { withErrorHandler } from '@/lib/api-error';
import { env } from '@/lib/env';
import { getMaxUploadSizeBytes, getAllowedExtensions } from '@/lib/system-settings';
import { EXT_TO_MIME, extractExtension, FORCE_DOWNLOAD_EXTENSIONS } from '@campfire/shared';

// OCI Object Storage 설정
const USE_OCI_STORAGE = !!(env.oci.namespace && env.oci.accessKey && env.oci.secretKey);

async function uploadToOci(buffer: Buffer, key: string, contentType: string, contentDisposition?: string): Promise<string> {
  const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');

  const endpoint = `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`;

  const s3 = new S3Client({
    region: 'us-east-1', // OCI S3 호환은 리전 무관 — endpoint가 결정
    endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: env.oci.accessKey,
      secretAccessKey: env.oci.secretKey,
    },
  });

  await s3.send(new PutObjectCommand({
    Bucket: env.oci.bucket,
    Key: key,
    Body: buffer,
    ContentType: contentType,
    ...(contentDisposition ? { ContentDisposition: contentDisposition } : {}),
  }));

  // Public URL (bucket access_type = ObjectReadWithoutList)
  return `https://objectstorage.${env.oci.region}.oraclecloud.com/n/${env.oci.namespace}/b/${env.oci.bucket}/o/${encodeURIComponent(key)}`;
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

  const maxSize = await getMaxUploadSizeBytes();
  const allowedExt = await getAllowedExtensions();
  const maxSizeMB = Math.round(maxSize / (1024 * 1024));

  if (file.size > maxSize) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: `파일 크기가 ${maxSizeMB}MB를 초과합니다` } },
      { status: 400 },
    );
  }

  // 검증·저장·Content-Type 모두 원본 파일명 확장자 기준 — file.type(스푸핑 가능)에 의존하지 않는다.
  const ext = extractExtension(file.name);
  if (!ext || !allowedExt.has(ext)) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: `지원하지 않는 파일 형식입니다 (.${ext || '?'})` } },
      { status: 400 },
    );
  }

  // 저장 Content-Type은 확장자에서 파생 — 위장 바이트가 와도 선언 타입과 일치(인라인 스크립트 실행 방지).
  const contentType = EXT_TO_MIME[ext] ?? 'application/octet-stream';
  // svg 등 직접 탐색 시 문서로 렌더되면 스크립트가 실행될 수 있는 타입은 강제 다운로드로 서빙.
  // (<img> 인라인 미리보기는 disposition 무시라 영향 없음. 로컬 dev 정적 서빙은 헤더 제어 불가 — OCI 운영 기준.)
  const contentDisposition = FORCE_DOWNLOAD_EXTENSIONS.has(ext)
    ? `attachment; filename*=UTF-8''${encodeURIComponent(String(file.name).slice(0, 255))}`
    : undefined;
  const storedName = `${randomUUID()}.${ext}`;
  const buffer = Buffer.from(await file.arrayBuffer());

  let url: string;
  if (USE_OCI_STORAGE) {
    url = await uploadToOci(buffer, storedName, contentType, contentDisposition);
  } else {
    url = await uploadToLocal(buffer, storedName);
  }

  return NextResponse.json({
    data: {
      fileName: String(file.name).slice(0, 255),
      fileSize: file.size,
      mimeType: contentType,
      url,
    },
  }, { status: 201 });
});
