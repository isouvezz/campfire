// Shared formatters and threshold helpers for monitoring page.
// Extracted to reduce duplication between HostCard, container list, and capacity bars.

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

// load avg color: thresholds scale with vCPU count (load > cpus*1.5 = critical, > cpus*0.8 = warn).
export function loadColor(load: number | null, cpus: number = 2): string {
  if (load === null) return 'text-zinc-400';
  if (load > cpus * 1.5) return 'text-red-400';
  if (load > cpus * 0.8) return 'text-yellow-400';
  return 'text-green-400';
}

// generic percent color: 70/85 thresholds for CPU/mem/disk utilization.
export function pctColor(pct: number | null): string {
  if (pct === null) return 'text-zinc-400';
  if (pct >= 85) return 'text-red-400';
  if (pct >= 70) return 'text-yellow-400';
  return 'text-green-400';
}

// recording capacity color pair (bg / text): saturates at 100% (capacity full → red).
export function recCapacityClasses(pct: number): { bg: string; text: string } {
  if (pct >= 100) return { bg: 'bg-red-500', text: 'text-red-400' };
  if (pct >= 70) return { bg: 'bg-yellow-500', text: 'text-yellow-400' };
  return { bg: 'bg-green-500', text: 'text-green-400' };
}

export type HealthStatusKind = 'healthy' | 'degraded' | 'down';

export interface HealthStatusPalette {
  bg: string;
  border: string;
  text: string;
  dot: string;
}

export const STATUS_PALETTES: Record<HealthStatusKind, HealthStatusPalette> = {
  healthy: { bg: 'bg-green-500/10', border: 'border-green-500/20', text: 'text-green-400', dot: 'bg-green-400' },
  degraded: { bg: 'bg-yellow-500/10', border: 'border-yellow-500/20', text: 'text-yellow-400', dot: 'bg-yellow-400' },
  down: { bg: 'bg-red-500/10', border: 'border-red-500/20', text: 'text-red-400', dot: 'bg-red-400' },
};

export const STATUS_LABELS_KO: Record<HealthStatusKind, string> = {
  healthy: '정상',
  degraded: '부분 장애',
  down: '중단',
};

// Health-check 결과를 카드 표시 상태로 매핑. undefined 또는 알 수 없는 status는 'down'으로 fallback —
// 응답 누락 시에도 사용자에게 "정상"으로 잘못 보이지 않도록 보수적으로 처리.
export function mapHealthStatus(c?: { status?: string } | null): HealthStatusKind {
  if (!c) return 'down';
  if (c.status === 'ok') return 'healthy';
  if (c.status === 'degraded') return 'degraded';
  return 'down';
}

export function getStatusPalette(status: string): HealthStatusPalette {
  return STATUS_PALETTES[status as HealthStatusKind] ?? STATUS_PALETTES.down;
}

export function getStatusLabel(status: string): string {
  return STATUS_LABELS_KO[status as HealthStatusKind] ?? status;
}
