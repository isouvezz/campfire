// Recording page formatting + status derivation helpers.
// Extracted from page.tsx so file-size/duration/started-at formatting and
// playable/in-flight status branching can be unit-tested without rendering
// the table or the preview overlay.

export type RecordingStatus =
  | 'STARTING'
  | 'ACTIVE'
  | 'ENDING'
  | 'COMPLETED'
  | 'FAILED'
  | 'ABORTED';

export type RecordingTrigger = 'AUTO' | 'ADMIN_EMERGENCY';

export interface RecordingStatusMeta {
  text: string;
  className: string;
}

// Korean badge text + Tailwind class per status.
export const STATUS_LABEL: Record<RecordingStatus, RecordingStatusMeta> = {
  STARTING: { text: '시작 중', className: 'bg-zinc-700/40 text-zinc-300' },
  ACTIVE: { text: '녹화 중', className: 'bg-red-900/40 text-red-300 animate-pulse' },
  ENDING: { text: '종료 중', className: 'bg-zinc-700/40 text-zinc-300' },
  COMPLETED: { text: '완료', className: 'bg-emerald-900/40 text-emerald-300' },
  FAILED: { text: '실패', className: 'bg-amber-900/40 text-amber-300' },
  ABORTED: { text: '응급 정지', className: 'bg-orange-900/40 text-orange-300' },
};

export function getStatusMeta(status: RecordingStatus): RecordingStatusMeta {
  return STATUS_LABEL[status];
}

// ABORTED + ADMIN_EMERGENCY → "(관리자)" suffix on the badge.
// AUTO trigger or any other status leaves the suffix empty.
export function getStatusSuffix(
  status: RecordingStatus,
  triggeredBy: RecordingTrigger,
): string {
  if (status === 'ABORTED' && triggeredBy === 'ADMIN_EMERGENCY') return ' (관리자)';
  return '';
}

// Bytes can arrive as a stringified BigInt (file_size column is BIGINT) or null.
// Non-finite parses fall back to em-dash so the table never shows "NaN B".
export function formatFileSize(raw: string | null): string {
  if (!raw) return '—';
  const bytes = Number(raw);
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

// Returns "h:mm:ss" if duration ≥ 1h, "m:ss" otherwise. null/0/negative → em-dash
// (a zero-duration recording is meaningless to display).
export function formatDurationMs(ms: number | null): string {
  if (!ms || ms <= 0) return '—';
  const seconds = Math.floor(ms / 1000);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// Korean 12-hour wall-clock formatting using local timezone:
//   "5월 9일 오후 3:30"
// Uses local getMonth/getDate/getHours so badge matches the user's clock.
export function formatStartedAt(iso: string): string {
  const d = new Date(iso);
  const month = d.getMonth() + 1;
  const day = d.getDate();
  const hours = d.getHours();
  const minutes = d.getMinutes().toString().padStart(2, '0');
  const ampm = hours < 12 ? '오전' : '오후';
  const displayHour = hours % 12 || 12;
  return `${month}월 ${day}일 ${ampm} ${displayHour}:${minutes}`;
}

// Playable = a finished recording that has a stored file. STARTING/ACTIVE/ENDING
// rows have no file yet; FAILED rows may also have no file.
export function isPlayable(status: RecordingStatus, fileKey: string | null): boolean {
  return (status === 'COMPLETED' || status === 'ABORTED') && !!fileKey;
}

// In-flight = recording lifecycle is not finished. Used to gate the abort button
// (you can only stop something currently being captured).
export function isInFlight(status: RecordingStatus): boolean {
  return status === 'STARTING' || status === 'ACTIVE' || status === 'ENDING';
}

// Build the recordings list URL with optional class filter. 'all' → no query
// param so server returns every class; specific classId is encoded for safety.
export function buildRecordingsListUrl(classFilter: string): string {
  const base = '/admin/api/v1/admin/recordings';
  if (!classFilter || classFilter === 'all') return base;
  return `${base}?classId=${encodeURIComponent(classFilter)}`;
}
