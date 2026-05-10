// Shared helpers and constants for the admin user-detail page.
// Extracted from page.tsx so the view stays declarative and the data-shaping
// logic (activity stats, enrollment filter, dropdown options) is unit-testable.

import { ROLE_BADGE } from '@/lib/constants';

export interface GlobalRoleOption {
  value: 'USER' | 'ADMIN' | 'BOT';
  label: string;
}

// 사용자 상세 화면의 globalRole select. CLASS_ROLES와 분리되어 있는 admin 전용 globalRole 3종.
// 순서는 운영자가 가장 자주 선택하는 순(일반 → 관리자 → 봇).
export const GLOBAL_ROLE_OPTIONS: readonly GlobalRoleOption[] = [
  { value: 'USER', label: '일반' },
  { value: 'ADMIN', label: '관리자' },
  { value: 'BOT', label: '봇' },
];

export interface ClassOption {
  id: string;
  name: string;
}

export interface EnrollmentEntry {
  id: string;
  role: string;
  class: { id: string; name: string };
}

// 클래스 등록 dropdown — 이미 등록된 클래스는 후보에서 제외해 중복 등록을 UI 단계에서 차단.
export function filterAvailableClasses(
  allClasses: readonly ClassOption[],
  enrollments: readonly EnrollmentEntry[],
): ClassOption[] {
  const enrolledIds = new Set(enrollments.map((e) => e.class.id));
  return allClasses.filter((c) => !enrolledIds.has(c.id));
}

// 활동 통계 — 초 단위 누적을 분으로 환산. Math.round로 30초 미만은 버리고 30초 이상은 1분으로 올림.
// 음수/NaN/undefined는 0으로 안전하게 처리해 dashboard 카드에 깨진 값이 표시되지 않게 한다.
export function formatTotalMinutes(totalDurationSeconds: number | null | undefined): number {
  if (typeof totalDurationSeconds !== 'number' || !Number.isFinite(totalDurationSeconds) || totalDurationSeconds <= 0) {
    return 0;
  }
  return Math.round(totalDurationSeconds / 60);
}

// 메시지 수 — 천 단위 구분자 포함 한국 로케일 표시 ("1,234").
// null/undefined/음수는 "0"으로 통일해 카드 UI가 빈 자리 없이 채워지게 한다.
export function formatMessageCount(count: number | null | undefined): string {
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
    return '0';
  }
  return Math.floor(count).toLocaleString('ko-KR');
}

export interface AddEnrollmentInput {
  classId: string;
  role: string;
}

// 등록 추가 POST body — classId trim하고, role 미지정 시 기본 STUDENT.
// trim 후 빈 문자열이면 null 반환해 호출 측이 요청 자체를 skip하도록 한다.
export function buildAddEnrollmentBody(
  input: AddEnrollmentInput,
): { classId: string; role: string } | null {
  const trimmed = input.classId.trim();
  if (!trimmed) return null;
  return { classId: trimmed, role: input.role || 'STUDENT' };
}

// 클래스 등록 row의 역할 뱃지 클래스. list 페이지의 getRoleBadgeClass는 USER로 fallback하지만
// enrollment 컨텍스트에서는 USER가 의미상 등장할 수 없으므로 STUDENT 팔레트로 fallback한다.
// 신규 ClassRole enum 추가 시에도 깨진 색상 대신 zinc 중성 톤이 표시된다.
export function getEnrollmentRoleBadgeClass(role: string): string {
  return ROLE_BADGE[role] ?? ROLE_BADGE['STUDENT'] ?? '';
}

export interface UpdateProfileInput {
  name: string;
  email: string;
  globalRole: string;
}

// 프로필 PATCH body — name/email은 양 끝 공백 제거(저장 시 ' simu '와 'simu' 동치 처리).
// globalRole은 GLOBAL_ROLE_OPTIONS의 controlled value이므로 trim 불필요.
// 단일 source of truth로 두어 호출부에 trim 위치가 흩어지지 않게 한다.
export function buildUpdateProfileBody(
  input: UpdateProfileInput,
): { name: string; email: string; globalRole: string } {
  return {
    name: input.name.trim(),
    email: input.email.trim(),
    globalRole: input.globalRole,
  };
}

// enrollments DELETE body — 서버는 classId 하나로 enrollment를 식별한다.
// buildAddEnrollmentBody와 짝을 이루는 helper로 두어 add/remove의 body shape 대칭이 코드로 드러난다.
export function buildRemoveEnrollmentBody(classId: string): { classId: string } {
  return { classId };
}

// reset-password 응답에서 임시 비밀번호 추출 — `{data:{temporaryPassword:string}}` shape.
// 누락/타입 mismatch 시 null을 반환해 호출부의 toast가 빈 비번으로 뜨는 사고를 방지한다.
// extractErrorMessage와 같은 정책(unknown 입력 + 구조적 가드)을 따른다.
export function extractTemporaryPassword(json: unknown): string | null {
  if (json && typeof json === 'object' && 'data' in json) {
    const data = (json as { data?: unknown }).data;
    if (data && typeof data === 'object' && 'temporaryPassword' in data) {
      const pw = (data as { temporaryPassword?: unknown }).temporaryPassword;
      if (typeof pw === 'string' && pw.length > 0) return pw;
    }
  }
  return null;
}

// 활동 통계 — 출석 세션 횟수. 정수 카운터지만 백엔드 누락/타입 변경에 대비해 0으로 fallback.
// formatMessageCount/formatTotalMinutes와 동일 정책으로 dashboard 카드의 빈 자리를 방지한다.
export function formatSessionCount(count: number | null | undefined): number {
  if (typeof count !== 'number' || !Number.isFinite(count) || count < 0) {
    return 0;
  }
  return Math.floor(count);
}
