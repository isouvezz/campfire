import { env } from '@/lib/env';

/**
 * 첨부파일 URL이 신뢰할 수 있는 스토리지에서 온 것인지 검증한다.
 *
 * 허용:
 * 1. 로컬 개발: /uploads/ 로 시작하는 상대 경로
 * 2. OCI 공개 URL: uploadToOci()가 반환하는 정확한 prefix
 *
 * 그 외 모든 URL은 거부한다 (외부 공격자 URL 포함).
 */
export function isAllowedAttachmentUrl(url: string): boolean {
  if (url.startsWith('/uploads/')) {
    return true;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;

    const ociPrefix = `https://objectstorage.${env.oci.region}.oraclecloud.com/n/${env.oci.namespace}/b/${env.oci.bucket}/o/`;
    // OCI 환경 변수가 설정되지 않은 경우(namespace 빈 문자열) prefix가 올바르지 않으므로 불일치 처리
    if (!env.oci.namespace) return false;

    return url.startsWith(ociPrefix);
  } catch {
    return false;
  }
}
