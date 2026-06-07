// 매니저 녹화 보기 표시 헬퍼. 순수 함수만 — 단위테스트 대상.
// 어드민 recordings/_lib.ts의 표시 로직 중 읽기 전용 화면에 필요한 부분만 미러.

export type RecordingStatus =
  | 'STARTING'
  | 'ACTIVE'
  | 'ENDING'
  | 'COMPLETED'
  | 'FAILED'
  | 'ABORTED';

export interface RecordingStatusMeta {
  text: string;
  className: string;
}

/** API 응답 data.recordings[] 1건. fileKey 원문은 노출하지 않고 playable boolean으로 대체. */
export interface RecordingListItem {
  id: string;
  startedAt: string;
  endedAt: string | null;
  durationMs: number | null;
  status: RecordingStatus;
  fileSize: string | null;
  errorReason: string | null;
  aiSummaryEnabled: boolean;
  playable: boolean;
}

export const STATUS_LABEL: Record<RecordingStatus, RecordingStatusMeta> = {
  STARTING: { text: '시작 중', className: 'bg-control/40 text-hover-foreground' },
  ACTIVE: { text: '녹화 중', className: 'bg-red-100 text-red-700 animate-pulse dark:bg-red-900/40 dark:text-red-300' },
  ENDING: { text: '종료 중', className: 'bg-control/40 text-hover-foreground' },
  COMPLETED: { text: '완료', className: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' },
  FAILED: { text: '실패', className: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' },
  ABORTED: { text: '응급 정지', className: 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300' },
};

export function getStatusMeta(status: RecordingStatus): RecordingStatusMeta {
  return STATUS_LABEL[status];
}

export function formatFileSize(raw: string | null): string {
  if (!raw) return '—';
  const bytes = Number(raw);
  if (!Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

export function formatDurationMs(ms: number | null): string {
  if (!ms || ms <= 0) return '—';
  const seconds = Math.floor(ms / 1000);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** "5월 9일 오후 3:30" — 클라이언트 로컬(KST) 기준. */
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

/** 재생 가능 = 완료(또는 응급정지)되어 파일이 저장된 녹화. */
export function isPlayable(status: RecordingStatus, hasFile: boolean): boolean {
  return (status === 'COMPLETED' || status === 'ABORTED') && hasFile;
}
