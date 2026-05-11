import type { Prisma, PrismaClient } from '@prisma/client';
import { isManagementRole } from '../role-presentation';

export interface ChannelAccessContext {
  prisma: PrismaClient | Prisma.TransactionClient;
  channelId: string;
  userId: string;
  enrollment?: { role: string } | null;
  userRole?: string;
}

/**
 * 메타: 채널 목록 노출 / rename / delete / 멤버·그룹 관리 / allowManagerBypass 토글.
 * 토글 OFF여도 운영 역할(INSTRUCTOR/ASSISTANT/MANAGER)은 메타 통제 가능.
 */
export async function canManageChannelMeta(ctx: ChannelAccessContext): Promise<boolean> {
  const channel = await ctx.prisma.channel.findUnique({
    where: { id: ctx.channelId },
    select: { id: true, isPrivate: true },
  });
  if (!channel) return false;
  if (!channel.isPrivate) return true;
  if (ctx.userRole === 'ADMIN') return true;
  if (ctx.enrollment && isManagementRole(ctx.enrollment.role as string)) return true;
  return await hasExplicitAccess(ctx);
}

/**
 * 콘텐츠: 메시지 조회·전송·핀·읽음·unread 등. 토글 OFF면 운영 역할도 차단.
 */
export async function canAccessChannelContent(ctx: ChannelAccessContext): Promise<boolean> {
  const channel = await ctx.prisma.channel.findUnique({
    where: { id: ctx.channelId },
    select: { id: true, isPrivate: true, allowManagerBypass: true },
  });
  if (!channel) return false;
  if (!channel.isPrivate) return true;
  if (ctx.userRole === 'ADMIN') return true;
  if (channel.allowManagerBypass && ctx.enrollment && isManagementRole(ctx.enrollment.role as string)) {
    return true;
  }
  return await hasExplicitAccess(ctx);
}

async function hasExplicitAccess(ctx: ChannelAccessContext): Promise<boolean> {
  const member = await ctx.prisma.channelMember.findUnique({
    where: { channelId_userId: { channelId: ctx.channelId, userId: ctx.userId } },
  });
  if (member) return true;

  const userGroups = await ctx.prisma.groupMember.findMany({
    where: { userId: ctx.userId },
    select: { groupId: true },
  });
  if (userGroups.length === 0) return false;

  const groupAccess = await ctx.prisma.channelGroup.findFirst({
    where: { channelId: ctx.channelId, groupId: { in: userGroups.map((g: { groupId: string }) => g.groupId) } },
  });
  return groupAccess !== null;
}
