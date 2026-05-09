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

// 공지 메시지 글자수 상한 — RichTextEditor 보조 라벨과 서버 검증의 단일 source of truth.
// 운영 노션 "공지 채널 정책"(옵션 B)과 동기화. 변경 시 백엔드 validation도 함께 조정.
export const MAX_MESSAGE_LENGTH = 2000;

// XHR 에러 응답 본문에서 사용자 메시지 추출. JSON.parse가 실패하거나 형식이 맞지 않으면
// fallback을 반환 — 호출 측이 try/catch로 감싸지 않아도 안전하게 사용 가능.
export function parseUploadErrorBody(responseText: string, fallback: string): string {
  try {
    const json = JSON.parse(responseText) as { error?: { message?: string } } | null;
    return extractErrorMessage(json, fallback);
  } catch {
    return fallback;
  }
}

// 클래스 단일 선택 토글 — 입력 Set은 mutate하지 않고 새 Set 반환.
// 이미 선택된 경우 제거, 아니면 추가.
export function toggleClassSelection(prev: Set<string>, id: string): Set<string> {
  const next = new Set(prev);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

// "전체 선택"/"전체 해제" 토글 — 현재 선택 개수가 전체와 같으면 비우고,
// 아니면 모든 id로 채운다. selectedClassIds.size === classes.length 비교를 단일 source로.
export function computeNextSelectAllState(
  currentSize: number,
  allIds: readonly string[],
): Set<string> {
  if (currentSize === allIds.length) return new Set();
  return new Set(allIds);
}

// 첨부 목록에 업로드 진행 중인 항목이 하나라도 있는지.
// 전송 버튼 disable 조건의 일부 — 진행 중에는 cancel 의도일 수 있어 차단.
export function hasUploadingFiles(files: PendingFileLike[]): boolean {
  return files.some((f) => f.uploading);
}

// 첨부 목록에 에러로 마킹된 항목이 하나라도 있는지.
// 사용자가 명시적으로 제거하기 전까지는 부분 전송 방지를 위해 send 차단.
export function hasErrorFiles(files: PendingFileLike[]): boolean {
  return files.some((f) => Boolean(f.error));
}
