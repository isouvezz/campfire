/**
 * 첨부파일 확장자 ↔ MIME 단일 소스(source of truth).
 *
 * 서버 업로드 검증, 클라이언트 `<input accept>`, 관리자 설정 설명이 모두 여기서 파생된다.
 * 보안 원칙: 실행 가능/문서 스크립트형 확장자(html/htm/js/mjs/exe/bat/sh/svg-as-document 등)는
 * 넣지 않는다. SVG는 운영에서 OCI(별도 오리진) + `<img>` 렌더라 스크립트가 격리되어 허용.
 * 검증은 **원본 파일명 확장자 기준**(스푸핑 안전 + hwp 등 빈 MIME 파일 허용). 저장 Content-Type도
 * 확장자에서 파생하므로, 위장한 바이트가 와도 선언 타입과 일치해 inline 스크립트 실행을 막는다.
 */
export const EXT_TO_MIME: Record<string, string> = {
  // 이미지 — 전부 <img>로 렌더(스크립트 미실행). svg는 OCI 별도 오리진이라 격리.
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
  // 문서 — 다운로드 링크로만 제공(인라인 렌더 없음).
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  hwp: 'application/x-hwp',
  hwpx: 'application/haansofthwpml',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
  // 텍스트/데이터 — 미리보기는 <pre>(이스케이프)라 XSS 안전.
  txt: 'text/plain',
  csv: 'text/csv',
  json: 'application/json',
  md: 'text/markdown',
  xml: 'application/xml',
  yaml: 'application/yaml',
  yml: 'application/yaml',
  log: 'text/plain',
  tsv: 'text/tab-separated-values',
  // 미디어 — 다운로드 링크(인라인 플레이어 아님).
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  // 압축 — 다운로드 링크.
  zip: 'application/zip',
  gz: 'application/gzip',
  '7z': 'application/x-7z-compressed',
  tar: 'application/x-tar',
  rar: 'application/vnd.rar',
};

/** 관리자가 별도 설정하지 않았을 때의 기본 허용 확장자 = 매핑된 확장자 전체. */
export const DEFAULT_ALLOWED_EXTENSIONS: readonly string[] = Object.keys(EXT_TO_MIME);

/**
 * 직접 URL 탐색 시 브라우저가 '문서'로 렌더하면 임베디드 스크립트가 실행될 수 있는 확장자.
 * 이런 타입은 서버가 `Content-Disposition: attachment`로 강제 다운로드시켜 실행을 막는다.
 * (`<img src>` 인라인 미리보기는 disposition을 무시하므로 이미지 렌더는 영향 없음.)
 * svg = `image/svg+xml`은 `<script>`/이벤트 핸들러 포함 가능 → 항상 attachment로 서빙.
 */
export const FORCE_DOWNLOAD_EXTENSIONS: ReadonlySet<string> = new Set(['svg']);

/** 파일명에서 소문자 확장자(마지막 `.` 뒤)를 추출. 확장자 없으면 ''. */
export function extractExtension(fileName: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(String(fileName).trim());
  return m?.[1]?.toLowerCase() ?? '';
}

/** 확장자 목록 → 대응 MIME 집합(매핑 없는 확장자는 무시). */
export function extensionsToMimes(exts: Iterable<string>): Set<string> {
  const set = new Set<string>();
  for (const ext of exts) {
    const mime = EXT_TO_MIME[ext];
    if (mime) set.add(mime);
  }
  return set;
}

/** 기본 허용 MIME 집합 — 기본 확장자에서 파생(+ 일부 브라우저가 보내는 대체 zip MIME 포함). */
export const DEFAULT_ALLOWED_MIME_TYPES: ReadonlySet<string> = new Set<string>([
  ...extensionsToMimes(DEFAULT_ALLOWED_EXTENSIONS),
  'application/x-zip-compressed', // Windows 탐색기 zip 대체 MIME
]);

/** `<input accept>` 문자열 — 확장자를 `.ext` 형태로 결합. */
export function buildAcceptAttribute(exts: readonly string[] = DEFAULT_ALLOWED_EXTENSIONS): string {
  return exts.map((e) => `.${e}`).join(',');
}
