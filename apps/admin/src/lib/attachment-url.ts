/**
 * 첨부파일 URL이 신뢰할 수 있는 스토리지에서 온 것인지 검증한다. (apps/web의 isAllowedAttachmentUrl 미러)
 *
 * 허용:
 * 1. 로컬 개발: /uploads/ 로 시작하는 상대 경로
 * 2. OCI 공개 URL: web uploadToOci()가 반환하는 정확한 prefix
 * 그 외 모든 URL은 거부(외부 공격자 URL 포함).
 *
 * 환경변수 해석은 apps/web env.oci와 **동일**해야 한다(저장 URL이 web /api/v1/upload에서 나오므로).
 * admin엔 별도 config 모듈이 없어 oci-s3.ts와 동일하게 process.env 직접 참조.
 */
const OCI_NAMESPACE = process.env['OCI_STORAGE_NAMESPACE'] ?? '';
const OCI_BUCKET = process.env['OCI_STORAGE_BUCKET'] ?? 'campfire-uploads';
const OCI_REGION = process.env['OCI_STORAGE_REGION'] ?? process.env['OCI_REGION'] ?? 'ap-chuncheon-1';

export function isAllowedAttachmentUrl(url: string): boolean {
  if (url.startsWith('/uploads/')) return true;

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    // namespace 미설정이면 prefix가 올바르지 않으므로 불일치 처리.
    if (!OCI_NAMESPACE) return false;
    const ociPrefix = `https://objectstorage.${OCI_REGION}.oraclecloud.com/n/${OCI_NAMESPACE}/b/${OCI_BUCKET}/o/`;
    return url.startsWith(ociPrefix);
  } catch {
    return false;
  }
}
