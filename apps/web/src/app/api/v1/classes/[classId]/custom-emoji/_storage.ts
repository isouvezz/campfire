import { env } from '@/lib/env';

const USE_OCI_STORAGE = !!(env.oci.namespace && env.oci.accessKey && env.oci.secretKey);

/**
 * 커스텀 이모지 이미지 객체를 스토리지에서 삭제(best-effort).
 * imageUrl 형식: 로컬 `/uploads/<name>` 또는 OCI `https://.../o/<urlencoded key>`.
 * 실패해도 throw하지 않는다(DB 삭제/생성 흐름을 막지 않기 위함).
 */
export async function deleteEmojiObject(imageUrl: string): Promise<void> {
  try {
    if (imageUrl.startsWith('/uploads/')) {
      const { unlink } = await import('fs/promises');
      const { join } = await import('path');
      const name = imageUrl.slice('/uploads/'.length);
      if (!name || name.includes('/') || name.includes('..')) return; // 경로 안전
      await unlink(join(process.cwd(), 'public', 'uploads', name));
      return;
    }
    const marker = '/o/';
    const idx = imageUrl.indexOf(marker);
    if (idx === -1 || !USE_OCI_STORAGE) return;
    const key = decodeURIComponent(imageUrl.slice(idx + marker.length));
    const { S3Client, DeleteObjectCommand } = await import('@aws-sdk/client-s3');
    const endpoint = `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`;
    const s3 = new S3Client({
      region: 'us-east-1',
      endpoint,
      forcePathStyle: true,
      credentials: { accessKeyId: env.oci.accessKey, secretAccessKey: env.oci.secretKey },
    });
    await s3.send(new DeleteObjectCommand({ Bucket: env.oci.bucket, Key: key }));
  } catch (err) {
    console.error('[custom-emoji] 객체 삭제 실패(무시):', err);
  }
}
