/**
 * 그룹 mention 알림 fanout — spec 2026-05-07-groups §5-2.
 *
 * 그룹 멤버 list × 채널 가시 사용자 교집합을 구해 본인(보낸이) 제외 후 notification 생성.
 * - public 채널: enrollment 있는 사용자에게 알림 가능
 * - private 채널: ChannelMember 또는 관리역할(INSTRUCTOR/ASSISTANT/MANAGER)/ADMIN만 가시
 *
 * 큰 그룹(200명) 기준 createMany 1건이라 DB 부하 가벼움.
 */
import { MANAGEMENT_ROLES } from '@campfire/shared';
import { prisma } from '../lib/prisma.js';

interface FanoutInput {
  messageId: string;
  channelId: string;
  classId: string;
  isPrivateChannel: boolean;
  senderId: string;
  groupIds: string[];
}

/** 멘션 알림을 생성하고, 알림을 받은(채널 가시) 사용자 id 목록을 반환(브로드캐스트 mentionedUserIds용). */
export async function fanoutGroupMentionNotifications(input: FanoutInput): Promise<string[]> {
  const { messageId, channelId, classId, isPrivateChannel, senderId, groupIds } = input;

  // 1. 그룹 멤버 list (unique union)
  const groupMembers = await prisma.groupMember.findMany({
    where: { groupId: { in: groupIds } },
    select: { userId: true },
  });
  const uniqueMemberIds = Array.from(new Set(groupMembers.map((m) => m.userId)));

  // 본인 제외
  const candidateIds = uniqueMemberIds.filter((u) => u !== senderId);
  if (candidateIds.length === 0) return [];

  // 2. 채널 가시 사용자 set 구성
  let visibleIds: Set<string>;
  if (isPrivateChannel) {
    // ChannelMember + 관리역할(INSTRUCTOR/ASSISTANT/MANAGER) + ADMIN
    const [members, privileged] = await Promise.all([
      prisma.channelMember.findMany({
        where: { channelId, userId: { in: candidateIds } },
        select: { userId: true },
      }),
      prisma.user.findMany({
        where: {
          id: { in: candidateIds },
          OR: [
            { globalRole: 'ADMIN' },
            {
              enrollments: {
                some: { classId, role: { in: [...MANAGEMENT_ROLES] } },
              },
            },
          ],
        },
        select: { id: true },
      }),
    ]);
    visibleIds = new Set([
      ...members.map((m) => m.userId),
      ...privileged.map((u) => u.id),
    ]);
  } else {
    // public 채널 — enrollment + ADMIN 가시
    const [enrolled, admins] = await Promise.all([
      prisma.enrollment.findMany({
        where: { classId, userId: { in: candidateIds } },
        select: { userId: true },
      }),
      prisma.user.findMany({
        where: { id: { in: candidateIds }, globalRole: 'ADMIN' },
        select: { id: true },
      }),
    ]);
    visibleIds = new Set([
      ...enrolled.map((e) => e.userId),
      ...admins.map((u) => u.id),
    ]);
  }

  const finalIds = candidateIds.filter((id) => visibleIds.has(id));
  if (finalIds.length === 0) return [];

  // 3. notification createMany — GROUP_MENTION type
  await prisma.notification.createMany({
    data: finalIds.map((userId) => ({
      userId,
      type: 'GROUP_MENTION' as const,
      messageId,
      channelId,
      isRead: false,
    })),
    skipDuplicates: true,
  });

  return finalIds;
}
