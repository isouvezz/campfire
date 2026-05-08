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

export const MANAGEMENT_ROLES = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER'] as const;
export type ManagementRole = typeof MANAGEMENT_ROLES[number];

export function isManagementRole(role: string | undefined | null): boolean {
  if (!role) return false;
  return (MANAGEMENT_ROLES as readonly string[]).includes(role);
}

export function getRoleLabel(role: string | undefined | null): string {
  if (!role) return '';
  return ROLE_LABELS[role as ClassRole] ?? role;
}
