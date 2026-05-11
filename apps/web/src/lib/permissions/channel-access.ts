import { prisma } from '@/lib/prisma';
import {
  canManageChannelMeta as canManageChannelMetaShared,
  canAccessChannelContent as canAccessChannelContentShared,
  type ChannelAccessContext as SharedContext,
} from '@campfire/shared';
import type { ClassRole } from '@prisma/client';

export interface ChannelAccessContext {
  channelId: string;
  userId: string;
  classId: string;
  enrollment?: { role: ClassRole } | null;
  userRole?: string;
}

function toShared(ctx: ChannelAccessContext): SharedContext {
  return {
    prisma,
    channelId: ctx.channelId,
    userId: ctx.userId,
    enrollment: ctx.enrollment ? { role: ctx.enrollment.role } : null,
    userRole: ctx.userRole,
  };
}

export const canManageChannelMeta = (ctx: ChannelAccessContext) =>
  canManageChannelMetaShared(toShared(ctx));
export const canAccessChannelContent = (ctx: ChannelAccessContext) =>
  canAccessChannelContentShared(toShared(ctx));
