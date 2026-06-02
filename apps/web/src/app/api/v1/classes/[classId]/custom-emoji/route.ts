import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { env } from '@/lib/env';
import { randomUUID } from 'crypto';
import { deleteEmojiObject } from './_storage';
import {
  isValidCustomEmojiName,
  CUSTOM_EMOJI_ALLOWED_MIME,
  CUSTOM_EMOJI_MAX_BYTES,
  CUSTOM_EMOJI_PER_CLASS_MAX,
  CUSTOM_EMOJI_MIME_EXT,
} from '@campfire/shared';

// OCI Object Storage 설정 (upload route와 동일)
const USE_OCI_STORAGE = !!(env.oci.namespace && env.oci.accessKey && env.oci.secretKey);

async function uploadToOci(buffer: Buffer, key: string, contentType: string): Promise<string> {
  const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');

  const endpoint = `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`;

  const s3 = new S3Client({
    region: 'us-east-1',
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
  }));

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

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { userId: true },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const emojis = await prisma.customEmoji.findMany({
    where: { classId },
    orderBy: { createdAt: 'desc' },
    select: { id: true, name: true, imageUrl: true, mimeType: true },
  });

  return NextResponse.json({ data: { emojis } });
});

export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
    select: { userId: true },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const formData = await req.formData();
  const name = String(formData.get('name') ?? '');
  const file = formData.get('file') as File | null;

  if (!file) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: '파일이 없습니다' } }, { status: 400 });
  }
  if (!isValidCustomEmojiName(name)) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: '이모지 이름은 소문자 영숫자로 시작하고 2~31자여야 합니다 (_, - 허용)' } },
      { status: 400 },
    );
  }
  if (!(CUSTOM_EMOJI_ALLOWED_MIME as readonly string[]).includes(file.type)) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: `지원하지 않는 이미지 형식입니다 (${file.type})` } },
      { status: 400 },
    );
  }
  if (file.size > CUSTOM_EMOJI_MAX_BYTES) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: `이미지 크기가 ${CUSTOM_EMOJI_MAX_BYTES / 1024}KB를 초과합니다` } },
      { status: 400 },
    );
  }

  const duplicate = await prisma.customEmoji.findUnique({
    where: { classId_name: { classId, name } },
    select: { id: true },
  });
  if (duplicate) {
    return NextResponse.json(
      { error: { code: 'CONFLICT', message: '이미 같은 이름의 이모지가 있습니다' } },
      { status: 409 },
    );
  }

  const count = await prisma.customEmoji.count({ where: { classId } });
  if (count >= CUSTOM_EMOJI_PER_CLASS_MAX) {
    return NextResponse.json(
      { error: { code: 'CONFLICT', message: '이 클래스의 커스텀 이모지가 가득 찼습니다' } },
      { status: 409 },
    );
  }

  const ext = CUSTOM_EMOJI_MIME_EXT[file.type];
  const uuid = randomUUID();
  const buffer = Buffer.from(await file.arrayBuffer());

  let url: string;
  if (USE_OCI_STORAGE) {
    const key = `custom-emoji/${classId}/${uuid}.${ext}`;
    url = await uploadToOci(buffer, key, file.type);
  } else {
    const storedName = `custom-emoji-${uuid}.${ext}`;
    url = await uploadToLocal(buffer, storedName);
  }

  let emoji;
  try {
    emoji = await prisma.customEmoji.create({
      data: {
        classId,
        name,
        imageUrl: url,
        mimeType: file.type,
        createdById: session.user.id,
      },
      select: { id: true, name: true, imageUrl: true, mimeType: true },
    });
  } catch (err) {
    // 동시 요청으로 unique(class_id, name) 충돌 시 — 업로드한 객체 정리 후 409.
    await deleteEmojiObject(url);
    if ((err as { code?: string }).code === 'P2002') {
      return NextResponse.json({ error: { code: 'CONFLICT', message: '이미 같은 이름의 이모지가 있습니다' } }, { status: 409 });
    }
    throw err;
  }

  return NextResponse.json({ data: { emoji } }, { status: 201 });
});
