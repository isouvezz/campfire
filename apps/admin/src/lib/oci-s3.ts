/**
 * OCI Object Storage(S3 호환) admin 측 공유 helper.
 *
 * admin recordings DELETE / download 등 여러 라우트에서 S3Client + bucket 조합을
 * 중복 초기화하던 것을 한 곳으로 모음. 환경변수 fallback은 기존 사용처와 동일.
 */
import { S3Client } from '@aws-sdk/client-s3';

export const OCI_BUCKET = process.env['OCI_STORAGE_BUCKET'] ?? 'campfire-uploads';

let cachedClient: S3Client | null = null;

export function getOciS3(): S3Client {
  if (cachedClient) return cachedClient;
  cachedClient = new S3Client({
    region: process.env['OCI_STORAGE_REGION'] ?? 'ap-seoul-1',
    endpoint: `https://${process.env['OCI_STORAGE_NAMESPACE']}.compat.objectstorage.${process.env['OCI_STORAGE_REGION']}.oraclecloud.com`,
    credentials: {
      accessKeyId: process.env['OCI_STORAGE_ACCESS_KEY'] ?? '',
      secretAccessKey: process.env['OCI_STORAGE_SECRET_KEY'] ?? '',
    },
    forcePathStyle: true,
  });
  return cachedClient;
}
