// Shared formatters, filter types, and query builders for the users admin page.
// Extracted from page.tsx to keep view code declarative and to make role/class
// filtering logic unit-testable in isolation.

import type { ClassRole } from '@campfire/shared';
import { ROLE_BADGE, ROLE_LABELS } from '@/lib/constants';

export interface UserClassEntry {
  id: string;
  name: string;
  role: ClassRole;
}

// 사용자 목록 row — list page와 export row 양쪽에서 공통으로 쓰는 단일 정의.
export interface UserItem {
  id: string;
  name: string;
  email: string;
  globalRole: string;
  isActive: boolean;
  createdAt: string;
  enrollmentCount: number;
  classes: UserClassEntry[];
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

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;
export const PAGE_SIZE_OPTIONS = [50, 100, 200] as const;

export interface UsersQueryParams {
  roleFilter: RoleFilter;
  classFilter: string;
  keyword: string;
  page: number;
  size: number;
}

// 서버 필터·페이지네이션 쿼리 = 화면 URL 쿼리(동일 파라미터명: keyword·classid·role·page·size).
// `all`/빈 검색어/기본 page(1)·size(50)는 생략해 URL을 깔끔히 유지한다.
export function buildUsersQuery({ roleFilter, classFilter, keyword, page, size }: UsersQueryParams): string {
  const params = new URLSearchParams();
  if (keyword) params.set('keyword', keyword);
  if (classFilter !== 'all') params.set('classid', classFilter);
  if (roleFilter !== 'all') params.set('role', roleFilter);
  if (page > 1) params.set('page', String(page));
  if (size !== DEFAULT_PAGE_SIZE) params.set('size', String(size));
  return params.toString();
}

// CSV 파일명 — 클래스 필터 적용 시 슬러그(classId 앞 8자) 포함해 어떤 컨텍스트의 export인지 명시.
export function buildExportFilename(classFilter: string, today: Date = new Date()): string {
  const classSlug = classFilter !== 'all' ? `_${classFilter.slice(0, 8)}` : '';
  return `users${classSlug}_${today.toISOString().slice(0, 10)}`;
}

// 활성/비활성 라벨 — 단일 source of truth로 두 곳(badge, CSV 상태 컬럼)에서 동일하게 사용.
export function getStatusLabel(isActive: boolean): string {
  return isActive ? '활성' : '비활성';
}

// 상태 뱃지 tailwind 클래스 — 활성=green, 비활성=zinc 중성 (운영자가 한눈에 구별).
export function getStatusBadgeClass(isActive: boolean): string {
  return isActive
    ? 'bg-green-500/10 text-green-400'
    : 'bg-zinc-700 text-zinc-500';
}

// 역할 라벨 — ROLE_LABELS lookup miss 시 raw role 문자열 fallback (신규 role enum 추가 시 빈 라벨 방지).
export function getRoleLabel(role: string): string {
  return ROLE_LABELS[role] ?? role;
}

// 역할 뱃지 tailwind 클래스 — ROLE_BADGE lookup miss 시 USER 중성 팔레트 fallback (신규 role 안전망).
export function getRoleBadgeClass(role: string): string {
  return ROLE_BADGE[role] ?? ROLE_BADGE['USER'] ?? '';
}

export interface BulkUserPayload {
  name: string;
  email: string;
  password: string;
  globalRole: string;
}

// CSV 가져오기 — password 미지정 시 부여하는 임시 비밀번호. 운영자는 import 직후 reset 권장.
export const BULK_IMPORT_DEFAULT_PASSWORD = 'changeme123!';
// CSV 가져오기 — role 미지정 시 일반 사용자로 생성.
export const BULK_IMPORT_DEFAULT_ROLE = 'USER';

// CSV 가져오기 payload — 빈 cell은 안전한 기본값으로 채워 서버 422를 방지하고 부분 import가 막히지 않게 한다.
export function buildBulkImportPayload(
  rows: readonly Record<string, string>[],
): { users: BulkUserPayload[] } {
  return {
    users: rows.map((r) => ({
      name: r['name'] ?? '',
      email: r['email'] ?? '',
      password: r['password'] ?? BULK_IMPORT_DEFAULT_PASSWORD,
      globalRole: r['role'] ?? BULK_IMPORT_DEFAULT_ROLE,
    })),
  };
}

// 생성일을 ko-KR 로케일로 포맷 — Excel에서 곧바로 읽히는 한국식 표기 ("2026. 5. 9.").
export function formatCreatedAtKR(iso: string): string {
  return new Date(iso).toLocaleDateString('ko-KR');
}

// API 에러 메시지 추출 — `{error:{message:string}}` 형태(서버 표준 응답)면 그 message를 우선 사용.
// 누락/타입 mismatch/빈 문자열 시 fallback으로 떨어져 운영자에게 toast가 빈 메시지로 뜨지 않게 한다.
// unknown 입력으로 받아 호출 측의 `as` 캐스팅을 제거한다.
export function extractErrorMessage(json: unknown, fallback: string): string {
  if (json && typeof json === 'object' && 'error' in json) {
    const err = (json as { error?: unknown }).error;
    if (err && typeof err === 'object' && 'message' in err) {
      const msg = (err as { message?: unknown }).message;
      if (typeof msg === 'string' && msg.length > 0) return msg;
    }
  }
  return fallback;
}

// 한글 컬럼 헤더 CSV row 한 건. classes는 ;-구분(formatClassesCSV)으로 cell 내부 ,와 충돌하지 않게,
// enrollmentCount는 null 안전(?? 0) String 변환으로 빈 cell이 0으로 표시되도록 한다.
// Record<string, string>로 두어 downloadCSV(Record<string, unknown>[])와 구조적 호환을 보장.
export type ExportRow = Record<string, string>;

export function buildExportRow(user: UserItem): ExportRow {
  return {
    이름: user.name,
    이메일: user.email,
    역할: ROLE_LABELS[user.globalRole] ?? user.globalRole,
    상태: getStatusLabel(user.isActive),
    '소속 클래스': formatClassesCSV(user.classes),
    '클래스 수': String(user.enrollmentCount ?? 0),
    생성일: formatCreatedAtKR(user.createdAt),
  };
}
