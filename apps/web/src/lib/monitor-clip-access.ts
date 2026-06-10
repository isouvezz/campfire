import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';

/** 모니터 클립 요청·열람 권한: 시스템 ADMIN 또는 해당 클래스 management role. canViewCaptures와 동일 규칙. */
export async function canAccessMonitorClips(
  user: { id: string; role: string },
  classId: string,
): Promise<boolean> {
  if (user.role === 'ADMIN') return true;
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: user.id, classId } },
    select: { role: true },
  });
  return isManagementRole(enrollment?.role);
}
