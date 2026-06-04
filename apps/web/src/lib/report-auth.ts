import { isManagementRole } from '@campfire/shared';
import { prisma } from '@/lib/prisma';

/**
 * 신고함 조회·처리 권한 — 글로벌 ADMIN 또는 해당 클래스의 매니저(management+)면 true.
 */
export async function canModerateReports(
  userId: string,
  globalRole: string,
  classId: string,
): Promise<boolean> {
  if (globalRole === 'ADMIN') return true;
  if (!classId) return false;
  const e = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId, classId } },
    select: { role: true },
  });
  return !!e && isManagementRole(e.role);
}
