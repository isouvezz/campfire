import { z } from 'zod';

export const RoleSchema = z.enum(['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT']);
export type ClassRole = z.infer<typeof RoleSchema>;

export const ROLE_LABELS: Record<ClassRole, string> = {
  INSTRUCTOR: '강사',
  ASSISTANT: '보조강사',
  MANAGER: '매니저',
  MENTOR: '멘토',
  STUDENT: '수강생',
};

export const ROLE_ORDER: Record<ClassRole, number> = {
  INSTRUCTOR: 0,
  ASSISTANT: 1,
  MANAGER: 2,
  MENTOR: 3,
  STUDENT: 4,
};

// 클래스 관리 권한(채널·설정·멤버·핀·공지·출결 등)은 매니저 단독. (2026-05-27 권한 재정의)
export const MANAGEMENT_ROLES = ['MANAGER'] as const;
export type ManagementRole = typeof MANAGEMENT_ROLES[number];

export function isManagementRole(role: string | undefined | null): boolean {
  if (!role) return false;
  return (MANAGEMENT_ROLES as readonly string[]).includes(role);
}

// 라이브 룸 모더레이션(강의·보이스·라운지: 조감·음소거·내보내기·손들기·메가폰 등)은
// 강사·보조강사·매니저. 표시 순서(ROLE_ORDER)·관리 권한(MANAGEMENT_ROLES)과 별개.
export const LECTURE_MODERATOR_ROLES = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER'] as const;
export type LectureModeratorRole = typeof LECTURE_MODERATOR_ROLES[number];

/**
 * "카메라 켜주세요" 자동 캡쳐 알림 모달 대상 = 수강생(STUDENT)만.
 * 강사·보조강사·매니저·멘토·ADMIN은 출석 대상이 아니므로 모달을 받지 않는다.
 * 역할 미상(undefined/null)은 false — 역할 로드 전 오인 알림 방지(보수적).
 */
export function isCameraNudgeTarget(role: string | undefined | null): boolean {
  return role === 'STUDENT';
}

export function isLectureModerator(role: string | undefined | null): boolean {
  if (!role) return false;
  return (LECTURE_MODERATOR_ROLES as readonly string[]).includes(role);
}

/**
 * 강의 자동 닫힘 판정 — 남은 참가자 역할 목록에 모더레이터가 하나도 없으면 true.
 * LiveKit participant_left webhook에서 listParticipants → enrollment role 매핑 후 호출.
 */
export function shouldCloseLecture(remainingRoles: (string | undefined | null)[]): boolean {
  return !remainingRoles.some((r) => isLectureModerator(r));
}

export function getRoleLabel(role: string | undefined | null): string {
  if (!role) return '';
  return ROLE_LABELS[role as ClassRole] ?? role;
}

const ALL_ROLES: readonly ClassRole[] = RoleSchema.options;

/**
 * actor가 대상(target)에게 부여할 수 있는 역할 목록.
 * UI(드롭다운 선택지)와 API(검증)가 공유하는 단일 권한 규칙.
 * - 자기 자신: 변경 불가
 * - ADMIN: 5역할 전부(매니저 포함)
 * - 매니저: 매니저 미만(강사·보조강사·멘토·수강생)만, 단 대상이 매니저면 불가
 * - 그 외: 권한 없음
 */
export function getAssignableRoles(params: {
  isAdmin: boolean;
  actorRole: string | undefined | null;
  targetRole: string | undefined | null;
  isSelf: boolean;
}): ClassRole[] {
  const { isAdmin, actorRole, targetRole, isSelf } = params;
  if (isSelf) return [];
  if (isAdmin) return [...ALL_ROLES];
  if (isManagementRole(actorRole)) {
    if (isManagementRole(targetRole)) return [];
    return ['INSTRUCTOR', 'ASSISTANT', 'MENTOR', 'STUDENT'];
  }
  return [];
}
