import { prisma } from '@/lib/prisma';
import { MANAGEMENT_ROLES } from '@campfire/shared';

/**
 * 사용자가 콘텐츠를 조회할 수 있는 채널 ID 목록.
 * 검색/멘션 등 cross-channel 조회에서 권한 필터로 사용.
 *
 * canAccessChannelContent와 정합:
 * - public 비-DM: 같은 클래스 enrolled
 * - private 비-DM: 명시 멤버 OR 그룹 접근 OR (allowManagerBypass + 관리역할 enrolled)
 * - DM: 구조적 참가자 매칭 (name 'dm:{me}:*' 또는 '*:{me}')
 * - ADMIN: 비-DM 전체 + 본인 참가 DM만 (타인 DM 검색/멘션 노출 차단)
 */
export async function getAccessibleChannelIds(userId: string, isAdmin: boolean): Promise<string[]> {
  if (isAdmin) {
    // ADMIN은 모든 비-DM 채널 + 본인 참가 DM만 (타인 DM 검색/멘션 노출 차단)
    // 비활성화(archived) 채널은 검색/멘션에서 제외
    const channels = await prisma.channel.findMany({
      where: {
        OR: [
          { type: { not: 'DM' }, isArchived: false },
          // DM은 members 관계 대신 name 패턴(dm:{a}:{b})으로 참가자 식별 — 구조상 참가자 2명, ':' 구분자로 anchoring
          { type: 'DM', OR: [
            { name: { startsWith: `dm:${userId}:` } },
            { name: { endsWith: `:${userId}` } },
          ] },
        ],
      },
      select: { id: true },
    });
    return channels.map((c) => c.id);
  }
  // 비-ADMIN: canAccessChannelContent와 동일 규칙. 비활성화 채널 제외.
  const channels = await prisma.channel.findMany({
    where: {
      OR: [
        { isPrivate: false, isArchived: false, type: { not: 'DM' }, class: { enrollments: { some: { userId } } } },
        { isPrivate: true, isArchived: false, type: { not: 'DM' }, OR: [
          { members: { some: { userId } } },
          { channelGroups: { some: { group: { members: { some: { userId } } } } } },
          { allowManagerBypass: true, class: { enrollments: { some: { userId, role: { in: [...MANAGEMENT_ROLES] } } } } },
        ] },
        { type: 'DM', OR: [
          { name: { startsWith: `dm:${userId}:` } },
          { name: { endsWith: `:${userId}` } },
        ] },
      ],
    },
    select: { id: true },
  });
  return channels.map((c) => c.id);
}
