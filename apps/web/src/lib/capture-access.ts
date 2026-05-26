import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';

/** 캡쳐 열람 권한: 시스템 ADMIN 또는 해당 클래스의 management role(강사·보조강사·매니저). */
export async function canViewCaptures(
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
