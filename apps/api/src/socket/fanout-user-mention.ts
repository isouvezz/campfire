/**
 * 사용자(@) mention 알림 fanout.
 *
 * 클라이언트가 보낸 멘션 대상 userId 후보를 **채널 가시 사용자**로 필터한 뒤 본인(보낸이) 제외하고
 * USER_MENTION notification을 생성한다. 가시성 규칙은 group-mention-fanout과 동일:
 * - public 채널: enrollment + ADMIN
 * - private 채널: ChannelMember + 관리역할(INSTRUCTOR/ASSISTANT/MANAGER) + ADMIN
 *
 * 본문에는 @이름(label)만 직렬화되므로, 권위 있는 멘션 신호는 이 id 기반 fanout이 담당한다.
 */
import { MANAGEMENT_ROLES } from '@campfire/shared';
import { prisma } from '../lib/prisma.js';

interface FanoutInput {
  messageId: string;
  channelId: string;
  classId: string;
  isPrivateChannel: boolean;
  senderId: string;
  /** 클라이언트가 보낸 멘션 대상 후보 (에디터 멘션 노드 id). 가시성은 여기서 재검증. */
  userIds: string[];
}

/** 멘션 알림을 생성하고, 알림을 받은(채널 가시) 사용자 id 목록을 반환(브로드캐스트 mentionedUserIds용). */
export async function fanoutUserMentionNotifications(input: FanoutInput): Promise<string[]> {
  const { messageId, channelId, classId, isPrivateChannel, senderId, userIds } = input;

  const candidateIds = Array.from(new Set(userIds)).filter((u) => u !== senderId);
  if (candidateIds.length === 0) return [];

  let visibleIds: Set<string>;
  if (isPrivateChannel) {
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
            { enrollments: { some: { classId, role: { in: [...MANAGEMENT_ROLES] } } } },
          ],
        },
        select: { id: true },
      }),
    ]);
    visibleIds = new Set([...members.map((m) => m.userId), ...privileged.map((u) => u.id)]);
  } else {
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
    visibleIds = new Set([...enrolled.map((e) => e.userId), ...admins.map((u) => u.id)]);
  }

  const finalIds = candidateIds.filter((id) => visibleIds.has(id));
  if (finalIds.length === 0) return [];

  await prisma.notification.createMany({
    data: finalIds.map((userId) => ({
      userId,
      type: 'USER_MENTION' as const,
      messageId,
      channelId,
      isRead: false,
    })),
    skipDuplicates: true,
  });

  return finalIds;
}
