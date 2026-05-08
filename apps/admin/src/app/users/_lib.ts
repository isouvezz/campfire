// Shared formatters, filter types, and query builders for the users admin page.
// Extracted from page.tsx to keep view code declarative and to make role/class
// filtering logic unit-testable in isolation.

import type { ClassRole } from '@campfire/shared';
import { ROLE_LABELS } from '@/lib/constants';

export interface UserClassEntry {
  id: string;
  name: string;
  role: ClassRole;
}

export type RoleFilter =
  | 'all'
  | 'ADMIN'
  | 'INSTRUCTOR'
  | 'ASSISTANT'
  | 'MANAGER'
  | 'MENTOR'
  | 'STUDENT'
  | 'BOT'
  | 'USER';

export interface RoleTab {
  key: RoleFilter;
  label: string;
}

// 사용자 테이블 상단 역할 필터 탭. 순서는 운영자가 자주 보는 순(강사·보조·매니저·멘토·수강생) → 관리자/봇.
export const ROLE_TABS: readonly RoleTab[] = [
  { key: 'all', label: '전체' },
  { key: 'INSTRUCTOR', label: '강사' },
  { key: 'ASSISTANT', label: '보조강사' },
  { key: 'MANAGER', label: '매니저' },
  { key: 'MENTOR', label: '멘토' },
  { key: 'STUDENT', label: '수강생' },
  { key: 'ADMIN', label: '관리자' },
  { key: 'BOT', label: '봇' },
];

// 화면용 — `,` 구분자로 한 줄 안에 자연스럽게 읽히도록.
export function formatClassesText(classes: readonly UserClassEntry[]): string {
  if (classes.length === 0) return '';
  return classes.map((c) => `${c.name} (${ROLE_LABELS[c.role] ?? c.role})`).join(', ');
}

// CSV 셀 안에서는 `,`가 컬럼 구분자와 충돌하므로 `;`로 구분 — Excel 파싱 안전.
export function formatClassesCSV(classes: readonly UserClassEntry[]): string {
  if (classes.length === 0) return '';
  return classes.map((c) => `${c.name} (${ROLE_LABELS[c.role] ?? c.role})`).join('; ');
}

export interface UsersQueryParams {
  roleFilter: RoleFilter;
  classFilter: string;
  search: string;
}

// 서버 필터링 — `all` 값과 빈 검색어는 쿼리에서 생략해 캐시 키를 단순화한다.
export function buildUsersQuery({ roleFilter, classFilter, search }: UsersQueryParams): string {
  const params = new URLSearchParams();
  if (roleFilter !== 'all') params.set('role', roleFilter);
  if (classFilter !== 'all') params.set('classId', classFilter);
  if (search) params.set('q', search);
  return params.toString();
}

// CSV 파일명 — 클래스 필터 적용 시 슬러그(classId 앞 8자) 포함해 어떤 컨텍스트의 export인지 명시.
export function buildExportFilename(classFilter: string, today: Date = new Date()): string {
  const classSlug = classFilter !== 'all' ? `_${classFilter.slice(0, 8)}` : '';
  return `users${classSlug}_${today.toISOString().slice(0, 10)}`;
}
