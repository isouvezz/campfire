// Shared helpers for the admin class-detail page.
// Extracted from page.tsx so the view stays declarative and the data-shaping
// logic (member grouping, attendance formatting, payload builders) is
// unit-testable in isolation. Mirrors the users/[userId]/_lib.ts pattern.

import { CLASS_ROLES, ROLE_BADGE, ROLE_ORDER } from '@/lib/constants';

export interface EnrollmentMember {
  id: string;
  role: string;
  enrolledAt: string;
  user: { id: string; name: string; email: string };
}

// 멤버 그룹 표시 순서 — shared의 ROLE_ORDER(map)를 클래스 역할 5종 키 배열로 변환.
// INSTRUCTOR 우선, STUDENT 후순위. 단일 source of truth로 멤버 탭과 강사 패널이 같은 우선순위를 공유한다.
export const ROLE_GROUP_ORDER: readonly string[] = [...CLASS_ROLES].sort(
  (a, b) => (ROLE_ORDER[a] ?? 999) - (ROLE_ORDER[b] ?? 999),
);

// 멤버 아바타 뱃지 클래스. 신규 ClassRole 추가 시에도 STUDENT 팔레트로 안전하게 fallback.
// list 페이지의 getRoleBadgeClass와 의미가 다름 — 여기는 클래스 컨텍스트(USER 등장 불가).
export function getMemberAvatarBadgeClass(role: string): string {
  return ROLE_BADGE[role] ?? ROLE_BADGE['STUDENT'] ?? '';
}

// 이름 첫 글자 → 아바타 이니셜. null/empty/whitespace는 빈 문자열로 안전 처리.
export function getNameInitial(name: string | null | undefined): string {
  if (!name) return '';
  const trimmed = name.trim();
  return trimmed.charAt(0);
}

// 출석 접속/종료 시각 — ko-KR 로케일 toLocaleString. node ICU 차이를 흡수하기 위해 위임.
export function formatAttendanceTime(iso: string): string {
  return new Date(iso).toLocaleString('ko-KR');
}

// 출석 종료 시각 — null이면 '-' (아직 접속 중). 다른 자리에서도 같은 placeholder를 보장.
export function formatAttendanceLeftTime(iso: string | null): string {
  if (!iso) return '-';
  return formatAttendanceTime(iso);
}

// 누적 접속 시간(초) → 분 단위 정수. null/0/undefined는 '-' 표시.
// 30초 미만은 버리고 30초 이상은 1분으로 올림(Math.round).
export function formatAttendanceDurationMinutes(durationSeconds: number | null | undefined): string {
  if (typeof durationSeconds !== 'number' || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return '-';
  }
  return String(Math.round(durationSeconds / 60));
}

// API 응답 json에서 error.message 추출. 누락/null은 fallback으로 통일.
// list 페이지의 extractErrorMessage(users/_lib)와 형상은 같지만 클래스 도메인 fallback 메시지를
// 호출 측에서 명시적으로 넘기도록 분리해 두었다.
export function extractClassErrorMessage(
  json: unknown,
  fallback: string,
): string {
  if (!json || typeof json !== 'object') return fallback;
  const err = (json as { error?: { message?: unknown } }).error;
  if (!err || typeof err !== 'object') return fallback;
  const msg = err.message;
  return typeof msg === 'string' && msg.length > 0 ? msg : fallback;
}

// 기본 정보 PATCH body — name trim, description trim 후 빈 문자열은 null로 정규화.
// list _lib의 buildCreateClassBody와 동일한 정규화 의도(빈 description = DB null).
export function buildPatchInfoBody(name: string, description: string): {
  name: string;
  description: string | null;
} {
  return {
    name: name.trim(),
    description: description.trim() || null,
  };
}

// 멤버 추가 POST body — email trim, role 그대로 전달(STUDENT 등 직접 지정).
export function buildAddMemberBody(email: string, role: string): {
  email: string;
  role: string;
} {
  return { email: email.trim(), role };
}

// CSV 벌크 추가 — 행마다 email/role 추출. role 누락 시 STUDENT로 default(가장 안전한 최소 권한).
export const BULK_MEMBER_DEFAULT_ROLE = 'STUDENT';

export function buildBulkMembersPayload(rows: readonly Record<string, string>[]): {
  members: { email: string; role: string }[];
} {
  return {
    members: rows.map((r) => ({
      email: r['email'] ?? '',
      role: r['role'] ?? BULK_MEMBER_DEFAULT_ROLE,
    })),
  };
}

// 채널 생성 POST body — name trim, type 그대로(TEXT/ANNOUNCEMENT/VOICE).
export function buildCreateChannelBody(name: string, type: string): {
  name: string;
  type: string;
} {
  return { name: name.trim(), type };
}

// 멤버 역할 변경 PATCH body — 단일 필드 wrapping. 호출 측이 인라인 객체를 만들지 않도록 일관화.
export function buildRoleChangeBody(role: string): { role: string } {
  return { role };
}

// 등록 멤버 배열에서 특정 역할만 필터링. page.tsx의 강사 패널/멤버 그룹에서 동일 패턴 반복 → 단일화.
// 호출 측에서 인라인 화살표 함수를 만들지 않도록 일관화하고, 입력 순서를 보존한다(no sort).
export function filterEnrollmentsByRole<T extends { role: string }>(
  enrollments: readonly T[],
  role: string,
): T[] {
  return enrollments.filter((e) => e.role === role);
}

// 강사 셔틀 — INSTRUCTOR 역할만 추출하는 thin wrapper. 정보 탭 강사 패널에서 사용.
// list _lib의 formatInstructors는 이름 배열만 받지만, 여기서는 enrollment row 단위 표시가 필요해 분리.
export function getInstructors<T extends { role: string }>(
  enrollments: readonly T[],
): T[] {
  return filterEnrollmentsByRole(enrollments, 'INSTRUCTOR');
}
