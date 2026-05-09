// Shared formatters, body builders, and validation invariants for the
// broadcast (일괄 공지) page. Extracted from page.tsx so view code stays
// declarative and the request/response/canSend logic is unit-testable in
// isolation.

// 업로드 input의 accept 속성 — 운영팀 노션 문서 "공지 첨부 정책"과 동기화.
// 신규 확장 추가는 양쪽을 함께 변경.
export const ALLOWED_FILE_ACCEPT =
  'image/jpeg,image/png,image/gif,image/webp,.pdf,.txt,.csv,.json,.zip,.gz,.doc,.docx,.xls,.xlsx,.ppt,.pptx';

export interface UploadResult {
  fileName: string;
  fileSize: number;
  mimeType: string;
  url: string;
}

export interface PendingFileLike {
  uploading: boolean;
  error?: string;
  result?: UploadResult;
}

export interface BroadcastBody {
  message: string;
  classIds: string[];
  attachments?: UploadResult[];
}

// 1024 미만은 'B', 1024^2 미만은 'KB' 정수, 그 이상은 'MB' 한 자리.
// 첨부 카드의 보조 라벨용 — 정확도보다 가시성을 우선해 반올림.
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`;
}

// 업로드 완료(success) + 결과 객체 보유 항목만 통과시킨다.
// uploading 중이거나 에러 상태인 첨부는 전송 페이로드에 포함되지 않는다.
export function extractSuccessfulAttachments(files: PendingFileLike[]): UploadResult[] {
  return files
    .filter((f): f is PendingFileLike & { result: UploadResult } =>
      !f.uploading && !f.error && Boolean(f.result),
    )
    .map((f) => f.result);
}

// 공지 전송 페이로드. 첨부 0개일 때 키 자체를 누락 — 서버가 '없음'을 빈 배열과
// 키 부재로 동일 처리하더라도 네트워크 페이로드를 작게 유지하기 위함.
export function buildBroadcastBody(args: {
  message: string;
  selectedClassIds: Iterable<string>;
  attachments: UploadResult[];
}): BroadcastBody {
  const body: BroadcastBody = {
    message: args.message.trim(),
    classIds: Array.from(args.selectedClassIds),
  };
  if (args.attachments.length > 0) body.attachments = args.attachments;
  return body;
}

// API 에러 응답에서 사용자에게 노출할 메시지를 안전하게 추출.
// 응답이 null/형식 불일치인 경우 fallback을 그대로 노출.
export function extractErrorMessage(
  json: { error?: { message?: string } } | null | undefined,
  fallback: string,
): string {
  return json?.error?.message ?? fallback;
}

// XHR 응답 본문을 UploadResult로 파싱. data 필드 누락 시 undefined.
// JSON.parse 실패는 throw — 호출 측이 reject로 변환.
export function parseUploadResponse(responseText: string): UploadResult | undefined {
  const json = JSON.parse(responseText) as { data?: UploadResult };
  return json.data;
}

// 공지 전송 가능 여부 — 메시지 비어 있으면 false, 대상 0개면 false,
// 업로드 진행 중이거나 에러 첨부가 하나라도 있으면 false.
export function computeCanSend(args: {
  message: string;
  selectedCount: number;
  isUploading: boolean;
  hasFileError: boolean;
}): boolean {
  return (
    args.message.trim().length > 0 &&
    args.selectedCount > 0 &&
    !args.isUploading &&
    !args.hasFileError
  );
}

// XHR upload progress 이벤트의 loaded/total을 0~100 정수 퍼센트로 환산.
// total === 0 (lengthComputable=false 케이스 등)은 0으로 정규화.
export function computeUploadPercent(loaded: number, total: number): number {
  if (!total || total <= 0) return 0;
  return Math.round((loaded / total) * 100);
}
