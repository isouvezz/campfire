/**
 * @all mention 알림 fanout.
 *
 * 채널 가시 사용자 전원(보낸이 제외)에게 GROUP_MENTION notification 생성.
 * - public 채널: classId enrollment + ADMIN
 * - private 채널: ChannelMember + 관리역할(INSTRUCTOR/ASSISTANT/MANAGER) + ADMIN
 *
 * group-mention-fanout과 동일한 가시성 규칙을 사용하되, 그룹 필터링 없이
 * 채널 가시 사용자 전체를 대상으로 한다.
 *
 * spec: docs/superpowers/specs/2026-05-11-chat-ux-fixes-design.md §3
 */
import { MANAGEMENT_ROLES } from '@campfire/shared';
import { prisma } from '../lib/prisma.js';

interface FanoutAllInput {
  messageId: string;
  channelId: string;
  classId: string;
  isPrivateChannel: boolean;
  senderId: string;
}

/** @all 알림을 생성하고, 알림을 받은(채널 가시) 사용자 id 목록을 반환(푸시·브로드캐스트용). */
export async function fanoutAllMentionNotifications(input: FanoutAllInput): Promise<string[]> {
  const { messageId, channelId, classId, isPrivateChannel, senderId } = input;

  let visibleIds: Set<string>;
  if (isPrivateChannel) {
    // ChannelMember + 관리역할(INSTRUCTOR/ASSISTANT/MANAGER) + ADMIN
    const [members, privileged] = await Promise.all([
      prisma.channelMember.findMany({
        where: { channelId },
        select: { userId: true },
      }),
      prisma.user.findMany({
        where: {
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
        where: { classId },
        select: { userId: true },
      }),
      prisma.user.findMany({
        where: { globalRole: 'ADMIN' },
        select: { id: true },
      }),
    ]);
    visibleIds = new Set([
      ...enrolled.map((e) => e.userId),
      ...admins.map((u) => u.id),
    ]);
  }

  // 본인 제외
  visibleIds.delete(senderId);
  if (visibleIds.size === 0) return [];

  const finalIds = [...visibleIds];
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
