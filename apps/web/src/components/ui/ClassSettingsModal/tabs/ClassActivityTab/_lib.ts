import type { ActivityMemberDto } from '@campfire/shared';

const STATUS_ORDER: Record<ActivityMemberDto['status'], number> = {
  idle: 0,
  online: 1,
  dnd: 2,
  offline: 3,
};

/**
 * TA가 신경 써야 할 순서대로 정렬.
 * idle > online > dnd > offline. 같은 status 내에선 이름 가나다순.
 */
export function sortMembers(members: ActivityMemberDto[]): ActivityMemberDto[] {
  return [...members].sort((a, b) => {
    const diff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name, 'ko');
  });
}

/**
 * 누적 활동 시간 ms → "Xh Ym" 또는 "Ym".
 * 1분 미만은 "0m".
 */
export function formatDuration(ms: number): string {
  if (ms < 60_000) return '0m';
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return `${hours}h ${minutes}m`;
}

/**
 * ISO 시각 → 상대 시간 한글 표현.
 * "방금" / "X분 전" / "X시간 전".
 */
export function formatRelativeTime(iso: string | null, now: Date = new Date()): string {
  if (!iso) return '-';
  const then = new Date(iso);
  const diffMs = now.getTime() - then.getTime();
  if (diffMs < 60_000) return '방금';
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  return `${hours}시간 전`;
}

/**
 * ISO 시각 → KST 기준 "HH:mm" 표현.
 */
export function formatKstHmm(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const mm = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}
