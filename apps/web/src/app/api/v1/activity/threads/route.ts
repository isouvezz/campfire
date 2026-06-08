import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { buildThreadItems, type ThreadAggRow } from '@/lib/activity-threads';
import { getBlockedUserIds } from '@/lib/blocks';

const PAGE = 30;

export const GET = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  const userId = session.user.id;
  const url = new URL(req.url);
  const classId = url.searchParams.get('classId');
  const cursor = url.searchParams.get('cursor');
  if (!classId) return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'classId required' } }, { status: 400 });
  if (cursor && Number.isNaN(Date.parse(cursor))) {
    return NextResponse.json({ error: { code: 'BAD_REQUEST', message: 'invalid cursor' } }, { status: 400 });
  }

  const enrollment = await prisma.enrollment.findFirst({ where: { userId, classId }, select: { role: true } });
  if (!enrollment && session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const candidates = await prisma.channel.findMany({
    where: { classId, type: { notIn: ['DM', 'LECTURE'] }, isArchived: false },
    select: { id: true, name: true, isPrivate: true, allowManagerBypass: true, classId: true },
  });
  const accessible: { id: string; name: string }[] = [];
  // NOTE: unread/route.ts와 동일한 per-channel 권한 루프. 런치 규모(클래스 50~100명)엔 충분하나
  // private 채널 fan-out이 커지면 channelMember 배치 조회로 최적화 여지(백로그).
  for (const ch of candidates) {
    const ok = await canAccessChannelContent({
      channelId: ch.id, userId, classId: ch.classId,
      enrollment: { role: enrollment?.role ?? 'STUDENT' }, userRole: session.user.role,
      channel: { isPrivate: ch.isPrivate, allowManagerBypass: ch.allowManagerBypass, isArchived: false },
    });
    if (ok) accessible.push({ id: ch.id, name: ch.name });
  }
  const channelIds = accessible.map((c) => c.id);
  const nameById = new Map(accessible.map((c) => [c.id, c.name]));
  if (channelIds.length === 0) return NextResponse.json({ data: [], meta: { nextCursor: null } });

  // 차단한 사용자가 루트인 스레드는 제외하고, 참가자/답글에서도 차단 발신자를 가린다(단방향 숨김).
  const blockedUserIds = await getBlockedUserIds(userId);
  const blockedSet = new Set(blockedUserIds);

  const myReplies = await prisma.message.findMany({
    where: { channelId: { in: channelIds }, userId, threadId: { not: null }, deletedAt: null },
    select: { threadId: true }, distinct: ['threadId'],
  });
  const myRoots = await prisma.message.findMany({
    where: { channelId: { in: channelIds }, userId, threadId: null, deletedAt: null, replies: { some: { deletedAt: null } } },
    select: { id: true },
  });
  const threadIdSet = new Set<string>([
    ...myReplies.map((m) => m.threadId!).filter(Boolean),
    ...myRoots.map((m) => m.id),
  ]);
  if (threadIdSet.size === 0) return NextResponse.json({ data: [], meta: { nextCursor: null } });
  const threadIds = [...threadIdSet];

  const roots = await prisma.message.findMany({
    where: { id: { in: threadIds }, deletedAt: null },
    select: {
      id: true, channelId: true, content: true, createdAt: true,
      user: { select: { id: true, name: true, avatarUrl: true } },
      replies: { where: { deletedAt: null }, orderBy: { createdAt: 'desc' },
        select: { createdAt: true, user: { select: { id: true, name: true, avatarUrl: true } } } },
    },
  });

  const unreadNotifs = await prisma.notification.findMany({
    where: { userId, type: 'THREAD_REPLY', isRead: false, message: { threadId: { in: threadIds } } },
    select: { id: true, message: { select: { threadId: true } } },
  });
  const unreadThreadIds = new Set(unreadNotifs.map((n) => n.message.threadId).filter(Boolean) as string[]);
  const unreadNotifIdsByThread = new Map<string, string[]>();
  for (const n of unreadNotifs) {
    const tid = n.message.threadId;
    if (!tid) continue;
    const arr = unreadNotifIdsByThread.get(tid) ?? [];
    arr.push(n.id);
    unreadNotifIdsByThread.set(tid, arr);
  }

  const rows: ThreadAggRow[] = roots
    // 안전망: roots는 id로만 조회하므로, 접근 불가 채널의 루트(cross-channel threadId 이상치 등)가
    // 새어 나오지 않도록 접근 가능 채널로 한 번 더 필터.
    .filter((r) => channelIds.includes(r.channelId))
    // 차단한 사용자가 루트 작성자인 스레드는 본문 preview 누출 차단 위해 통째 제외.
    .filter((r) => !blockedSet.has(r.user.id))
    .map((r) => {
      const lastReplyAt = r.replies[0]?.createdAt ?? r.createdAt;
      const participantMap = new Map<string, { id: string; name: string; avatarUrl: string | null }>();
      participantMap.set(r.user.id, { id: r.user.id, name: r.user.name, avatarUrl: r.user.avatarUrl });
      // 차단한 사용자는 참가자 목록에서도 제외(아바타/이름 노출 방지).
      for (const rep of r.replies) {
        if (blockedSet.has(rep.user.id)) continue;
        participantMap.set(rep.user.id, { id: rep.user.id, name: rep.user.name, avatarUrl: rep.user.avatarUrl });
      }
      return {
        rootId: r.id, channelId: r.channelId, channelName: nameById.get(r.channelId) ?? '',
        rootUserId: r.user.id, rootUserName: r.user.name, rootContent: r.content, rootCreatedAt: r.createdAt,
        replyCount: r.replies.length, lastReplyAt,
        participants: [...participantMap.values()].slice(0, 5),
        unread: unreadThreadIds.has(r.id),
        unreadNotificationIds: unreadNotifIdsByThread.get(r.id) ?? [],
      };
    })
    .filter((row) => (cursor ? row.lastReplyAt.getTime() < Date.parse(cursor) : true));

  const { items, nextCursor } = buildThreadItems(rows, PAGE);
  return NextResponse.json({ data: items, meta: { nextCursor } });
});
