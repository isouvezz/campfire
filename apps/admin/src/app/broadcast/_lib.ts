// Shared formatters, body builders, and validation invariants for the
// broadcast (일괄 공지) page. Extracted from page.tsx so view code stays
// declarative and the request/response/canSend logic is unit-testable in
// isolation.
import { buildAcceptAttribute } from '@campfire/shared';

// 업로드 input의 accept 속성 — 허용 확장자 단일 소스(@campfire/shared/file-types)에서 파생.
// 웹 채팅 첨부와 동일 목록을 써서 admin 공지 첨부가 일반 사용자보다 좁아지지 않게 한다.
export const ALLOWED_FILE_ACCEPT = buildAcceptAttribute();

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

// /admin/api/v1/admin/classes 응답 → 폼이 쓰는 ClassOption[] 매핑.
// data 누락/null 모두 빈 배열로 정규화 — 호출 측이 옵셔널 체이닝을 반복하지 않도록.
// id/name 필드만 남겨 최소 surface로 좁힌다 (응답에 다른 필드가 추가되어도 폼에 영향 없음).
export function mapClassesResponse(
  json: { data?: ReadonlyArray<{ id: string; name: string }> | null } | null | undefined,
): Array<{ id: string; name: string }> {
  const list = json?.data ?? [];
  return list.map((c) => ({ id: c.id, name: c.name }));
}

// 공지 전송 confirm dialog 본문. selectedCount는 호출 측이 0 검증을 끝낸 상태 가정 —
// 0개 전송은 send 버튼 disable로 차단되므로 여기는 단순 포맷터.
export function formatBroadcastConfirmMessage(selectedCount: number): string {
  return `${selectedCount}개 클래스의 공지 채널에 메시지를 전송합니다.`;
}

// "전체 선택"/"전체 해제" 토글 버튼 라벨. computeNextSelectAllState와 짝이 되는 표시 측 helper —
// 동일한 size===length 비교를 라벨/동작에서 두 번 작성하지 않도록 단일화.
export function selectAllButtonLabel(currentSize: number, totalSize: number): string {
  return currentSize === totalSize ? '전체 해제' : '전체 선택';
}

// "대상 클래스 (선택/전체)" 라벨. 분자/분모를 한 곳에서 포맷해 JSX 템플릿 리터럴 중복 제거.
export function formatTargetClassLabel(selectedCount: number, totalCount: number): string {
  return `대상 클래스 (${selectedCount}/${totalCount})`;
}

// "첨부 파일 (개수)" 라벨. 첨부 카드 헤더 — 단순 카운트지만 포맷 일관성을 위한 단일 source.
export function formatAttachmentCountLabel(count: number): string {
  return `첨부 파일 (${count})`;
}
