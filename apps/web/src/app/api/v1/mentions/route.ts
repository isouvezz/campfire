import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { getAccessibleChannelIds } from '@/lib/permissions/accessible-channels';
import { getBlockedUserIds } from '@/lib/blocks';

/**
 * GET /api/v1/mentions — 현재 사용자가 멘션된 메시지 목록
 *
 * 두 가지 소스 통합 (둘 다 Notification 권위 신호 기반):
 * - 사용자 멘션 (`@사용자이름`): Notification 테이블의 type=USER_MENTION row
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

  // 클래스 스코프(선택) — 허브 멘션 탭은 항상 classId를 보낸다. 미지정이면 종전대로 전 클래스
  // 통합(하위호환). 지정 시 take:limit이 클래스 내부에서 적용되도록 message.channel.classId로 좁힌다
  // (멀티클래스 사용자가 타클래스 최신 멘션 ≥limit개에 밀려 현재 클래스 멘션이 누락되던 M4 수정).
  const classId = req.nextUrl.searchParams.get('classId');
  const classScopeClause = classId ? { channel: { classId } } : {};

  // 권한 필터 — 사용자가 접근 못 하는 채널(private/DM)에서 본인 이름이 거론된 메시지를
  // content까지 받는 leak 차단. 멘션 조회를 accessible 채널 범위로 한정.
  const accessibleChannelIds = await getAccessibleChannelIds(session.user.id, session.user.role === 'ADMIN');

  // 차단한 사용자가 발신한 멘션은 노출하지 않는다(단방향 메시지 숨김 스펙). 차단 0명이면 no-op.
  const blockedUserIds = await getBlockedUserIds(session.user.id);
  const blockedAuthorClause = blockedUserIds.length ? { user: { id: { notIn: blockedUserIds } } } : {};

  // 멘션 메시지 공통 select (USER/GROUP 동일 MentionItem shape).
  const mentionMessageSelect = {
    id: true,
    content: true,
    mentions: true,
    deletedAt: true,
    threadId: true,
    createdAt: true,
    user: { select: { id: true, name: true, avatarUrl: true } },
    channel: { select: { id: true, name: true, classId: true, type: true } },
  } as const;

  // 사용자 멘션 — Notification 테이블의 USER_MENTION (권위 신호). display-name 본문 스캔 대신
  // 알림 기반으로 전환해 타인 멘션 오탐/빈명 누출/notif-less 영구 미읽음 제거.
  const userMentionNotifs = accessibleChannelIds.length === 0 ? [] : await prisma.notification.findMany({
    where: {
      userId: session.user.id,
      type: 'USER_MENTION',
      message: {
        deletedAt: null,
        channelId: { in: accessibleChannelIds },
        ...classScopeClause,
        ...blockedAuthorClause,
      },
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: {
      id: true,
      isRead: true,
      message: { select: mentionMessageSelect },
    },
  });

  // 그룹 멘션 — Notification 테이블의 GROUP_MENTION.
  // group 분기도 accessible 채널 스코프 재검증(권한상실 비밀채널 본문 누출 차단)+차단 발신자 제외.
  const groupMentionNotifs = accessibleChannelIds.length === 0 ? [] : await prisma.notification.findMany({
    where: {
      userId: session.user.id,
      type: 'GROUP_MENTION',
      message: {
        deletedAt: null,
        channelId: { in: accessibleChannelIds },
        ...classScopeClause,
        ...blockedAuthorClause,
      },
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: {
      id: true,
      isRead: true,
      message: { select: mentionMessageSelect },
    },
  });

  // soft-delete·차단·접근불가 채널은 이미 query where에서 제외됨 (message: {deletedAt:null, channelId in ...}).
  const activeUserMentionNotifs = userMentionNotifs;
  const activeGroupMentionNotifs = groupMentionNotifs;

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

  const userItems: MentionItem[] = activeUserMentionNotifs.map((n) => ({
    id: n.message.id,
    kind: 'user',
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
    createdAt: n.message.createdAt.toISOString(),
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
      createdAt: n.message.createdAt.toISOString(),
    };
  });

  // 시간순 병합 + limit
  const merged = [...userItems, ...groupItems]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, limit);

  return NextResponse.json({ data: merged });
});
