import { prisma } from '@/lib/prisma';
import { MANAGEMENT_ROLES } from '@campfire/shared';

/**
 * 사용자가 콘텐츠를 조회할 수 있는 채널 ID 목록.
 * 검색/멘션 등 cross-channel 조회에서 권한 필터로 사용.
 *
 * 권한 규칙:
 * - public 채널: 같은 클래스 enrolled
 * - private 채널(DM 제외): 명시 member OR 같은 클래스 management 역할
 * - DM: 구조적 참가자 매칭 (name 'dm:{me}:*' 또는 '*:{me}'). DM은 management
 *   bypass 불가 — DM allowManagerBypass=false + type 분기로 isPrivate:true 브랜치에서 제외.
 */
export async function getAccessibleChannelIds(userId: string, isAdmin: boolean): Promise<string[]> {
  if (isAdmin) {
    const channels = await prisma.channel.findMany({ select: { id: true } });
    return channels.map((c) => c.id);
  }
  const channels = await prisma.channel.findMany({
    where: {
      OR: [
        { isPrivate: false, type: { not: 'DM' }, class: { enrollments: { some: { userId } } } },
        {
          isPrivate: true,
          type: { not: 'DM' },
          OR: [
            { members: { some: { userId } } },
            { class: { enrollments: { some: { userId, role: { in: [...MANAGEMENT_ROLES] } } } } },
          ],
        },
        {
          type: 'DM',
          OR: [
            { name: { startsWith: `dm:${userId}:` } },
            { name: { endsWith: `:${userId}` } },
          ],
        },
      ],
    },
    select: { id: true },
  });
  return channels.map((c) => c.id);
}
