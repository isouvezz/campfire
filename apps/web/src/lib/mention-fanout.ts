/**
 * REST 메시지 경로(첨부·오프라인)의 멘션 알림 fanout.
 *
 * 소켓 경로(apps/api/src/socket/*-fanout)와 **동일한 가시성 규칙·알림 타입**을 web prisma로 미러한다.
 * 두 경로가 갈라지면 멘션 누락/중복 버그가 나므로 로직을 의도적으로 일치시킨다:
 * - public 채널 가시 = enrollment + ADMIN
 * - private 채널 가시 = ChannelMember + 관리역할(INSTRUCTOR/ASSISTANT/MANAGER) + ADMIN
 * 항상 본인(보낸이) 제외. 알림을 받은 userId 목록을 반환(브로드캐스트 mentionedUserIds용).
 */
import { MANAGEMENT_ROLES } from '@campfire/shared';
import { prisma } from '@/lib/prisma';

interface VisibilityCtx {
  channelId: string;
  classId: string;
  isPrivateChannel: boolean;
}

/** candidateIds 중 채널 가시 사용자만 남김(본인 제외는 호출 측 책임). */
async function filterVisible(candidateIds: string[], ctx: VisibilityCtx): Promise<Set<string>> {
  const { channelId, classId, isPrivateChannel } = ctx;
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
    return new Set([...members.map((m) => m.userId), ...privileged.map((u) => u.id)]);
  }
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
  return new Set([...enrolled.map((e) => e.userId), ...admins.map((u) => u.id)]);
}

interface FanoutCtx extends VisibilityCtx {
  messageId: string;
  senderId: string;
}

/** 그룹 멘션 — 그룹 멤버 ∩ 가시. GROUP_MENTION 생성. 수신자 id 반환. */
export async function fanoutGroupMentions(ctx: FanoutCtx, groupIds: string[]): Promise<string[]> {
  if (groupIds.length === 0) return [];
  const groupMembers = await prisma.groupMember.findMany({
    where: { groupId: { in: groupIds } },
    select: { userId: true },
  });
  const candidateIds = Array.from(new Set(groupMembers.map((m) => m.userId))).filter((u) => u !== ctx.senderId);
  if (candidateIds.length === 0) return [];
  const visible = await filterVisible(candidateIds, ctx);
  const finalIds = candidateIds.filter((id) => visible.has(id));
  if (finalIds.length === 0) return [];
  await prisma.notification.createMany({
    data: finalIds.map((userId) => ({ userId, type: 'GROUP_MENTION' as const, messageId: ctx.messageId, channelId: ctx.channelId, isRead: false })),
    skipDuplicates: true,
  });
  return finalIds;
}

/** 사용자(@) 멘션 — 후보 ∩ 가시. USER_MENTION 생성. 수신자 id 반환. */
export async function fanoutUserMentions(ctx: FanoutCtx, userIds: string[]): Promise<string[]> {
  const candidateIds = Array.from(new Set(userIds)).filter((u) => u !== ctx.senderId);
  if (candidateIds.length === 0) return [];
  const visible = await filterVisible(candidateIds, ctx);
  const finalIds = candidateIds.filter((id) => visible.has(id));
  if (finalIds.length === 0) return [];
  await prisma.notification.createMany({
    data: finalIds.map((userId) => ({ userId, type: 'USER_MENTION' as const, messageId: ctx.messageId, channelId: ctx.channelId, isRead: false })),
    skipDuplicates: true,
  });
  return finalIds;
}

/** @all 멘션 — 채널 가시 사용자 전원(본인 제외)에게 GROUP_MENTION 생성. 수신자 id 반환(푸시용). */
export async function fanoutAllMentions(ctx: FanoutCtx): Promise<string[]> {
  const { channelId, classId, isPrivateChannel, senderId, messageId } = ctx;
  let visibleIds: Set<string>;
  if (isPrivateChannel) {
    const [members, privileged] = await Promise.all([
      prisma.channelMember.findMany({ where: { channelId }, select: { userId: true } }),
      prisma.user.findMany({
        where: {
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
      prisma.enrollment.findMany({ where: { classId }, select: { userId: true } }),
      prisma.user.findMany({ where: { globalRole: 'ADMIN' }, select: { id: true } }),
    ]);
    visibleIds = new Set([...enrolled.map((e) => e.userId), ...admins.map((u) => u.id)]);
  }
  visibleIds.delete(senderId);
  if (visibleIds.size === 0) return [];
  const finalIds = [...visibleIds];
  await prisma.notification.createMany({
    data: finalIds.map((userId) => ({ userId, type: 'GROUP_MENTION' as const, messageId, channelId, isRead: false })),
    skipDuplicates: true,
  });
  return finalIds;
}
