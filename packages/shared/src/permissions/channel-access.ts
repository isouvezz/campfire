import type { Prisma, PrismaClient } from '@prisma/client';
import { isManagementRole } from '../role-presentation';

/** 호출자가 이미 channel을 조회해 두었으면 그대로 넘겨 중복 fetch 회피.
 *  필드 부족 시 라이브러리가 자체적으로 다시 fetch. */
export interface ChannelMetaInput {
  isPrivate: boolean;
  allowManagerBypass?: boolean;
}

export interface ChannelAccessContext {
  prisma: PrismaClient | Prisma.TransactionClient;
  channelId: string;
  userId: string;
  enrollment?: { role: string } | null;
  userRole?: string;
  /** 호출자가 이미 조회한 channel meta — 라이브러리 안에서의 중복 fetch 방지. */
  channel?: ChannelMetaInput | null;
}

async function getChannelMeta(ctx: ChannelAccessContext, needBypass: boolean): Promise<ChannelMetaInput | null> {
  if (ctx.channel) {
    if (needBypass && ctx.channel.allowManagerBypass === undefined) {
      // 호출자가 bypass 안 줬으면 안전하게 다시 fetch
      const ch = await ctx.prisma.channel.findUnique({
        where: { id: ctx.channelId },
        select: { isPrivate: true, allowManagerBypass: true },
      });
      return ch;
    }
    return ctx.channel;
  }
  return await ctx.prisma.channel.findUnique({
    where: { id: ctx.channelId },
    select: { isPrivate: true, allowManagerBypass: true },
  });
}

/**
 * 메타: 채널 목록 노출 / rename / delete / 멤버·그룹 관리 / allowManagerBypass 토글.
 * 매니저(관리 권한자) + ADMIN만 메타 통제 가능. (강사·보조강사는 관리 권한 없음 — 2026-05-27)
 */
export async function canManageChannelMeta(ctx: ChannelAccessContext): Promise<boolean> {
  const channel = await getChannelMeta(ctx, false);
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
  const channel = await getChannelMeta(ctx, true);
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
