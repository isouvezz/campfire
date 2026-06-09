import type { Prisma, PrismaClient } from '@prisma/client';
import { isManagementRole } from '../role-presentation';

/** 호출자가 이미 channel을 조회해 두었으면 그대로 넘겨 중복 fetch 회피.
 *  필드 부족 시 라이브러리가 자체적으로 다시 fetch. */
export interface ChannelMetaInput {
  isPrivate: boolean;
  allowManagerBypass?: boolean;
  /** 비활성화(아카이빙) 여부. 콘텐츠 접근 차단에 사용. 호출자가 안 주면 라이브러리가 fetch. */
  isArchived?: boolean;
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

async function getChannelMeta(ctx: ChannelAccessContext, needBypass: boolean, needArchived = false): Promise<ChannelMetaInput | null> {
  if (ctx.channel) {
    // 호출자가 콘텐츠 분기 필드(bypass·isArchived)를 안 줬으면 안전하게 다시 fetch.
    const missingBypass = needBypass && ctx.channel.allowManagerBypass === undefined;
    const missingArchived = needArchived && ctx.channel.isArchived === undefined;
    if (missingBypass || missingArchived) {
      return await ctx.prisma.channel.findUnique({
        where: { id: ctx.channelId },
        select: { isPrivate: true, allowManagerBypass: true, isArchived: true },
      });
    }
    return ctx.channel;
  }
  return await ctx.prisma.channel.findUnique({
    where: { id: ctx.channelId },
    select: { isPrivate: true, allowManagerBypass: true, isArchived: true },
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
 *
 * 비활성화(archived) 채널은 전원 콘텐츠 접근 차단 — 매니저·ADMIN 포함(재활성화 후 접근).
 * 메타 통제(canManageChannelMeta)는 archived여도 가능해야 토글로 복원할 수 있으므로 여기서만 차단.
 */
export async function canAccessChannelContent(ctx: ChannelAccessContext): Promise<boolean> {
  const channel = await getChannelMeta(ctx, true, true);
  if (!channel) return false;
  if (channel.isArchived) return false;
  if (!channel.isPrivate) return true;
  if (ctx.userRole === 'ADMIN') return true;
  if (channel.allowManagerBypass && ctx.enrollment && isManagementRole(ctx.enrollment.role as string)) {
    return true;
  }
  return await hasExplicitAccess(ctx);
}

/** 배치 접근 판정 입력 — 한 클래스의 여러 채널을 한 번에 처리(목록 로드용). */
export interface BatchChannelInput {
  id: string;
  isPrivate: boolean;
  allowManagerBypass?: boolean | null;
  /** 필수 — 누락 시 archived 콘텐츠가 fail-open으로 노출될 수 있어 호출자가 반드시 명시. */
  isArchived: boolean;
}
export interface ChannelAccessFlags {
  /** 목록 노출(canManageChannelMeta와 동일 의미). */
  canManage: boolean;
  /** 콘텐츠 접근(canAccessChannelContent와 동일 의미). */
  canAccess: boolean;
}

/**
 * 여러 채널의 접근 권한을 **배치로** 판정한다(목록 로드 시 채널마다 직렬 쿼리하던 N+1 제거).
 * canManageChannelMeta / canAccessChannelContent와 의미가 **정확히 동일**해야 한다(아래 per-channel
 * 로직은 두 함수의 분기를 그대로 옮긴 것). explicit access(채널 멤버 / 그룹)는 비공개 채널에 한해
 * 단 3번의 쿼리(channelMember·groupMember·channelGroup)로 모아 받는다. ADMIN은 항상 통과라 쿼리 생략.
 */
export async function resolveChannelAccessBatch(
  ctx: { prisma: PrismaClient | Prisma.TransactionClient; userId: string; userRole?: string; enrollment?: { role: string } | null },
  channels: BatchChannelInput[],
): Promise<Map<string, ChannelAccessFlags>> {
  const isAdmin = ctx.userRole === 'ADMIN';
  const isManagement = !!(ctx.enrollment && isManagementRole(ctx.enrollment.role));
  const privateIds = channels.filter((c) => c.isPrivate).map((c) => c.id);

  // explicit access는 비공개 채널에만 필요하고, ADMIN은 항상 통과라 조회 불필요.
  let memberSet = new Set<string>();
  let groupAccessSet = new Set<string>();
  if (privateIds.length > 0 && !isAdmin) {
    const [members, userGroups] = await Promise.all([
      ctx.prisma.channelMember.findMany({
        where: { userId: ctx.userId, channelId: { in: privateIds } },
        select: { channelId: true },
      }),
      ctx.prisma.groupMember.findMany({ where: { userId: ctx.userId }, select: { groupId: true } }),
    ]);
    memberSet = new Set(members.map((m: { channelId: string }) => m.channelId));
    const groupIds = userGroups.map((g: { groupId: string }) => g.groupId);
    if (groupIds.length > 0) {
      const cgs = await ctx.prisma.channelGroup.findMany({
        where: { channelId: { in: privateIds }, groupId: { in: groupIds } },
        select: { channelId: true },
      });
      groupAccessSet = new Set(cgs.map((c: { channelId: string }) => c.channelId));
    }
  }

  const result = new Map<string, ChannelAccessFlags>();
  for (const c of channels) {
    const explicit = memberSet.has(c.id) || groupAccessSet.has(c.id);
    // canManageChannelMeta: !private→true / ADMIN→true / management→true / else explicit
    const canManage = !c.isPrivate ? true : isAdmin ? true : isManagement ? true : explicit;
    // canAccessChannelContent: archived→false / !private→true / ADMIN→true / (bypass&&management)→true / else explicit
    const canAccess = c.isArchived
      ? false
      : !c.isPrivate
        ? true
        : isAdmin
          ? true
          : c.allowManagerBypass && isManagement
            ? true
            : explicit;
    result.set(c.id, { canManage, canAccess });
  }
  return result;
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
