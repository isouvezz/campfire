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

export function isLectureModerator(role: string | undefined | null): boolean {
  if (!role) return false;
  return (LECTURE_MODERATOR_ROLES as readonly string[]).includes(role);
}

export function getRoleLabel(role: string | undefined | null): string {
  if (!role) return '';
  return ROLE_LABELS[role as ClassRole] ?? role;
}
