import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { getAccessibleChannelIds } from '@/lib/permissions/accessible-channels';

/**
 * GET /api/v1/mentions — 현재 사용자가 멘션된 메시지 목록
 *
 * 두 가지 소스 통합:
 * - 사용자 멘션 (`@사용자이름`): Message.content full-text 검색
 * - 그룹 멘션 (`@@그룹슬러그`): Notification 테이블의 type=GROUP_MENTION row
 *
 * NotificationInbox가 단일 endpoint로 두 종류 모두 받아 시간순 정렬해 표시.
 */
export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const limit = Math.min(parseInt(req.nextUrl.searchParams.get('limit') ?? '30', 10) || 30, 50);
  const userName = session.user.name ?? '';

  // 권한 필터 — 사용자가 접근 못 하는 채널(private/DM)에서 본인 이름이 거론된 메시지를
  // content까지 받는 leak 차단. content full-text scan 도 accessible 채널 범위로 한정.
  const accessibleChannelIds = await getAccessibleChannelIds(session.user.id, session.user.role === 'ADMIN');

  // 사용자 멘션 — content에 `@사용자이름` 포함
  const userMentions = accessibleChannelIds.length === 0 ? [] : await prisma.message.findMany({
    where: {
      deletedAt: null,
      userId: { not: session.user.id },
      channelId: { in: accessibleChannelIds },
      content: { contains: `@${userName}`, mode: 'insensitive' },
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: {
      user: { select: { id: true, name: true, avatarUrl: true } },
      channel: { select: { id: true, name: true, classId: true, type: true } },
    },
  });

  // 그룹 멘션 — Notification 테이블의 GROUP_MENTION
  const groupMentionNotifs = await prisma.notification.findMany({
    where: {
      userId: session.user.id,
      type: 'GROUP_MENTION',
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: {
      message: {
        select: {
          id: true,
          content: true,
          mentions: true,
          deletedAt: true,
          threadId: true,
          user: { select: { id: true, name: true, avatarUrl: true } },
          channel: { select: { id: true, name: true, classId: true, type: true } },
        },
      },
    },
  });

  // soft-delete된 메시지가 연결된 알림 제외
  const activeGroupMentionNotifs = groupMentionNotifs.filter((n) => n.message.deletedAt === null);

  // 그룹 mentions JSON에서 그룹 ID 추출 후 그룹명 조회 (UI에 어떤 그룹으로 멘션됐는지 표시)
  const groupIds = new Set<string>();
  for (const n of activeGroupMentionNotifs) {
    const ms = (n.message.mentions as { type?: string; groupId?: string }[] | null) ?? [];
    for (const m of ms) {
      if (m.type === 'group' && m.groupId) groupIds.add(m.groupId);
    }
  }
  const groups = groupIds.size > 0
    ? await prisma.group.findMany({
        where: { id: { in: [...groupIds] } },
        select: { id: true, name: true, slug: true },
      })
    : [];
  const groupMap = new Map(groups.map((g) => [g.id, g]));

  type MentionItem = {
    id: string;
    kind: 'user' | 'group';
    notificationId?: string;
    isRead?: boolean;
    channelId: string;
    channelName: string;
    classId: string;
    channelType: string;
    userId: string;
    userName: string;
    userAvatarUrl?: string | null;
    content: string;
    threadId: string | null;
    groupNames?: string[];
    groupSlugs?: string[];
    createdAt: string;
  };

  const userMessageIds = userMentions.map((m) => m.id);
  const userMentionNotifs = userMessageIds.length === 0 ? [] : await prisma.notification.findMany({
    where: { userId: session.user.id, type: 'USER_MENTION', messageId: { in: userMessageIds } },
    select: { id: true, messageId: true, isRead: true },
    // asc → 중복(같은 messageId) 알림이 있어도 Map이 마지막(=최신)을 남기도록 결정적 순서.
    orderBy: { createdAt: 'asc' },
  });
  const userNotifByMsg = new Map(userMentionNotifs.map((n) => [n.messageId, n]));

  const userItems: MentionItem[] = userMentions.map((m) => ({
    id: m.id,
    kind: 'user',
    notificationId: userNotifByMsg.get(m.id)?.id,
    isRead: userNotifByMsg.get(m.id)?.isRead ?? false,
    channelId: m.channel.id,
    channelName: m.channel.name,
    classId: m.channel.classId,
    channelType: m.channel.type,
    userId: m.user.id,
    userName: m.user.name,
    userAvatarUrl: m.user.avatarUrl,
    threadId: m.threadId,
    content: m.content,
    createdAt: m.createdAt.toISOString(),
  }));

  const groupItems: MentionItem[] = activeGroupMentionNotifs.map((n) => {
    const ms = (n.message.mentions as { type?: string; groupId?: string }[] | null) ?? [];
    const gIds = ms.filter((x) => x.type === 'group' && x.groupId).map((x) => x.groupId!);
    const gNames: string[] = [];
    const gSlugs: string[] = [];
    for (const gid of gIds) {
      const g = groupMap.get(gid);
      if (g) { gNames.push(g.name); gSlugs.push(g.slug); }
    }
    return {
      id: n.message.id,
      kind: 'group',
      notificationId: n.id,
      isRead: n.isRead,
      channelId: n.message.channel.id,
      channelName: n.message.channel.name,
      classId: n.message.channel.classId,
      channelType: n.message.channel.type,
      userId: n.message.user.id,
      userName: n.message.user.name,
      userAvatarUrl: n.message.user.avatarUrl,
      threadId: n.message.threadId,
      content: n.message.content,
      groupNames: gNames,
      groupSlugs: gSlugs,
      createdAt: n.createdAt.toISOString(),
    };
  });

  // 시간순 병합 + limit
  const merged = [...userItems, ...groupItems]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, limit);

  return NextResponse.json({ data: merged });
});
