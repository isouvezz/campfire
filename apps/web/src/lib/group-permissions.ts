import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';

/**
 * 클래스 내부 그룹 관리 권한 — INSTRUCTOR/ASSISTANT/MANAGER(자기 클래스만) + ADMIN(모든 클래스).
 * spec: docs/superpowers/specs/2026-05-07-groups.md
 */
export async function canManageGroups(
  userId: string | undefined,
  globalRole: string | undefined,
  classId: string,
): Promise<boolean> {
  if (!userId) return false;
  if (globalRole === 'ADMIN') return true;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId, classId } },
    select: { role: true },
  });
  if (!enrollment) return false;
  return isManagementRole(enrollment.role);
}

/**
 * 클래스 가시 권한 — enrolled 또는 ADMIN. 그룹 list/suggestion 조회용.
 */
export async function canViewClass(
  userId: string | undefined,
  globalRole: string | undefined,
  classId: string,
): Promise<boolean> {
  if (!userId) return false;
  if (globalRole === 'ADMIN') return true;
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId, classId } },
    select: { id: true },
  });
  return !!enrollment;
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$|^[a-z0-9]$/;

/** slug 유효성 — 영문 lowercase + 숫자 + 하이픈, 1~40자, 시작/끝 alphanumeric */
export function isValidGroupSlug(slug: string): boolean {
  if (typeof slug !== 'string') return false;
  if (slug.length < 1 || slug.length > 40) return false;
  return SLUG_RE.test(slug);
}
