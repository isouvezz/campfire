// Shared types, filter logic, and presentation helpers for the classes admin page.
// Extracted from page.tsx so the view can stay declarative and the filter/badge
// logic is unit-testable in isolation.

export interface ClassItem {
  id: string;
  name: string;
  description: string | null;
  isArchived: boolean;
  createdAt: string;
  memberCount: number;
  channelCount: number;
  instructors: string[];
}

export type StatusFilter = 'all' | 'active' | 'archived';

export interface StatusTab {
  key: StatusFilter;
  label: string;
}

// 클래스 목록 상단 상태 필터 탭. 운영자가 가장 자주 보는 순서: 전체 → 활성 → 보관됨.
export const STATUS_TABS: readonly StatusTab[] = [
  { key: 'all', label: '전체' },
  { key: 'active', label: '활성' },
  { key: 'archived', label: '보관됨' },
];

// 단일 source of truth — 활성/보관 라벨. 뱃지와 다른 표시 자리에서 동일하게 재사용.
export function getClassStatusLabel(isArchived: boolean): string {
  return isArchived ? '보관됨' : '활성';
}

// 상태 뱃지 tailwind 클래스 — 활성=green(운영중 강조), 보관=zinc 중성(눈에 덜 띄게).
export function getClassStatusBadgeClass(isArchived: boolean): string {
  return isArchived
    ? 'bg-zinc-700 text-zinc-400'
    : 'bg-green-500/10 text-green-400';
}

// 강사 배열 → 표시 문자열. null/undefined/빈 배열 모두 '-'로 통일해 빈 셀이 보이지 않게 한다.
export function formatInstructors(instructors: readonly string[] | null | undefined): string {
  if (!instructors || instructors.length === 0) return '-';
  return instructors.join(', ');
}

// 생성일을 ko-KR 로케일로 포맷. node ICU 차이를 줄이기 위해 toLocaleDateString에 위임.
export function formatCreatedAtKR(iso: string): string {
  return new Date(iso).toLocaleDateString('ko-KR');
}

export interface ClassFilterParams {
  search: string;
  statusFilter: StatusFilter;
}

// 목록 필터 — status × 이름 substring(대소문자 무시). 검색어가 빈 문자열이면 이름 필터를 건너뛴다.
// search match는 toLowerCase 양쪽 비교 — 한국어는 lowercase가 항등이라 영어 혼합 검색만 영향.
export function filterClasses(
  classes: readonly ClassItem[],
  { search, statusFilter }: ClassFilterParams,
): ClassItem[] {
  const needle = search.toLowerCase();
  return classes.filter((c) => {
    if (statusFilter === 'active' && c.isArchived) return false;
    if (statusFilter === 'archived' && !c.isArchived) return false;
    if (needle && !c.name.toLowerCase().includes(needle)) return false;
    return true;
  });
}

// 클래스 생성 payload — description trim 후 빈 문자열은 null로 정규화 (DB nullable 컬럼 의도와 일치).
export function buildCreateClassBody(name: string, description: string, id?: string): {
  name: string;
  description: string | null;
  id?: string;
} {
  const body = {
    name: name.trim(),
    description: description.trim() || null,
  };
  const trimmedId = id?.trim();
  return trimmedId ? { ...body, id: trimmedId } : body;
}

// 복제 payload — 원본명 + ' (복사본)' 접미사. 운영자가 복제본을 한눈에 식별.
export const CLONE_SUFFIX = ' (복사본)';

export function buildClonePayload(originalName: string): { name: string } {
  return { name: `${originalName}${CLONE_SUFFIX}` };
}

// 보관 토글 payload — 현재 상태의 부정. 단일 PATCH 호출로 양방향 처리.
export function buildArchiveTogglePayload(isArchived: boolean): { isArchived: boolean } {
  return { isArchived: !isArchived };
}
