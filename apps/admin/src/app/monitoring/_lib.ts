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
