import { env } from '@/lib/env';

/**
 * 녹화 파일(OCI Object Storage)의 presigned 다운로드 URL(15분) 발급.
 * captures download 라우트와 동일하게 env.oci(config 모듈) + dynamic import 사용.
 */
export async function getRecordingDownloadUrl(fileKey: string): Promise<string> {
  const { S3Client, GetObjectCommand } = await import('@aws-sdk/client-s3');
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
  const s3 = new S3Client({
    region: env.oci.region,
    endpoint: `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`,
    forcePathStyle: true,
    credentials: { accessKeyId: env.oci.accessKey, secretAccessKey: env.oci.secretKey },
  });
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: env.oci.bucket, Key: fileKey }), { expiresIn: 900 });
}
