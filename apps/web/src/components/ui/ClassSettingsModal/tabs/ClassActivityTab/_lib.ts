import type { ActivityMemberDto, DerivedStatus } from '@campfire/shared';

const STATUS_ORDER: Record<ActivityMemberDto['status'], number> = {
  idle: 0,
  online: 1,
  dnd: 2,
  offline: 3,
};

export type SortKey = 'status' | 'name' | 'activeMs' | 'lastActivityAt';
export type SortDir = 'asc' | 'desc';

/** lastActivityAt(ISO|null) → 비교용 epoch ms. null은 가장 오래됨(0). */
function lastActivityValue(m: ActivityMemberDto): number {
  return m.lastActivityAt ? new Date(m.lastActivityAt).getTime() : 0;
}

/**
 * 멤버 정렬. key·dir로 정렬 기준 지정.
 *
 * - 기본값 key='status', dir='asc' → 기존 동작(자리비움>온라인>방해금지>오프라인, 동순위 이름 가나다).
 * - 모든 key에서 동순위는 이름 가나다순으로 안정화.
 */
export function sortMembers(
  members: ActivityMemberDto[],
  key: SortKey = 'status',
  dir: SortDir = 'asc',
): ActivityMemberDto[] {
  const sign = dir === 'desc' ? -1 : 1;
  return [...members].sort((a, b) => {
    let primary: number;
    switch (key) {
      case 'name':
        primary = a.name.localeCompare(b.name, 'ko');
        break;
      case 'activeMs':
        primary = a.activeMs - b.activeMs;
        break;
      case 'lastActivityAt':
        primary = lastActivityValue(a) - lastActivityValue(b);
        break;
      case 'status':
      default:
        primary = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
        break;
    }
    if (primary !== 0) return primary * sign;
    // 동순위 tiebreak: 이름 가나다(방향 무관하게 항상 asc).
    return a.name.localeCompare(b.name, 'ko');
  });
}

/**
 * 이름 부분일치 필터. 공백 query면 전체 반환. 대소문자 무시.
 */
export function filterMembersByName(
  members: ActivityMemberDto[],
  query: string,
): ActivityMemberDto[] {
  const q = query.trim().toLowerCase();
  if (q === '') return members;
  return members.filter((m) => m.name.toLowerCase().includes(q));
}

export interface StatusSummary {
  online: number;
  idle: number;
  offline: number;
}

/**
 * derivedStatus 기준 상태 요약(표시되는 상태점과 일치).
 * - online: ONLINE, DND (활동 중)
 * - idle: IDLE
 * - offline: OFFLINE, INVISIBLE
 */
export function summarizeStatuses(members: ActivityMemberDto[]): StatusSummary {
  const summary: StatusSummary = { online: 0, idle: 0, offline: 0 };
  for (const m of members) {
    const s: DerivedStatus = m.derivedStatus;
    if (s === 'ONLINE' || s === 'DND') summary.online += 1;
    else if (s === 'IDLE') summary.idle += 1;
    else summary.offline += 1;
  }
  return summary;
}

/**
 * 누적 활동 시간 ms → "Xh Ym" 또는 "Ym". 1분 미만은 "0m". (레거시 영문 포맷)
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
 * ISO 시각 → 상대 시간 한글 표현. "방금" / "X분 전" / "X시간 전".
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

/**
 * 한국어 "X시간 Y분" / "X분" / "0분" 포맷. 누적 ms 표시용.
 * (CurrentLocationCard에서 이관 — 표 뷰 단일 출처)
 */
export function formatKoreanDuration(ms: number): string {
  if (ms < 60_000) return '0분';
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}분`;
  if (minutes === 0) return `${hours}시간`;
  return `${hours}시간 ${minutes}분`;
}

/**
 * 체류 시간 = now - startedAt. "방금" / "X분째" / "X시간 Y분".
 * (CurrentLocationCard에서 이관)
 */
export function formatDwellElapsed(startedAt: string, now: Date): string {
  const diffMs = now.getTime() - new Date(startedAt).getTime();
  if (diffMs < 60_000) return '방금';
  const totalMinutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}분째`;
  if (minutes === 0) return `${hours}시간`;
  return `${hours}시간 ${minutes}분`;
}

/**
 * ISO → 상대 시간 한글 표현. "방금" / "X분 전" / "X시간 전" / "X일 전".
 * (CurrentLocationCard에서 이관 — 일 단위까지 표현)
 */
export function formatRelativeTimeKr(iso: string | null, now: Date): string {
  if (!iso) return '-';
  const diffMs = now.getTime() - new Date(iso).getTime();
  if (diffMs < 60_000) return '방금';
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;
  const days = Math.floor(hours / 24);
  return `${days}일 전`;
}
