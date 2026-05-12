import { prisma } from '@/lib/prisma';
import {
  canManageChannelMeta as canManageChannelMetaShared,
  canAccessChannelContent as canAccessChannelContentShared,
  type ChannelAccessContext as SharedContext,
  type ChannelMetaInput,
} from '@campfire/shared';
import type { ClassRole } from '@prisma/client';

export interface ChannelAccessContext {
  channelId: string;
  userId: string;
  classId: string;
  enrollment?: { role: ClassRole } | null;
  userRole?: string;
  /** 호출자가 이미 조회한 channel meta — 중복 fetch 방지용. isPrivate 필수, allowManagerBypass는 콘텐츠 분기에서만 사용. */
  channel?: ChannelMetaInput | null;
}

function toShared(ctx: ChannelAccessContext): SharedContext {
  return {
    prisma,
    channelId: ctx.channelId,
    userId: ctx.userId,
    enrollment: ctx.enrollment ? { role: ctx.enrollment.role } : null,
    userRole: ctx.userRole,
    channel: ctx.channel,
  };
}

export const canManageChannelMeta = (ctx: ChannelAccessContext) =>
  canManageChannelMetaShared(toShared(ctx));
export const canAccessChannelContent = (ctx: ChannelAccessContext) =>
  canAccessChannelContentShared(toShared(ctx));
