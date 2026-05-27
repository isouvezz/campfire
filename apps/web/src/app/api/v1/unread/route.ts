import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';

// 전역 unread — 사용자의 모든 enrollment 채널(권한 필터) + 참여 DM.
// 클래스 스코프(`/classes/[classId]/unread`)와 달리 classId 무관 → 글로벌 DM 화면·
// 클래스 전환에서도 카운트 유지. (unread 표시 레이어 — dwell/activity 무관)
export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const userId = session.user.id;

  const enrollments = await prisma.enrollment.findMany({
    where: { userId },
    select: { classId: true, role: true },
  });

  const channelIds: string[] = [];

  for (const e of enrollments) {
    const candidates = await prisma.channel.findMany({
      where: { classId: e.classId, type: { not: 'DM' } },
      select: { id: true, isPrivate: true, allowManagerBypass: true, classId: true },
    });
    for (const ch of candidates) {
      const allowed = await canAccessChannelContent({
        channelId: ch.id,
        userId,
        classId: ch.classId,
        enrollment: { role: e.role },
        userRole: session.user.role,
      });
      if (allowed) channelIds.push(ch.id);
    }
  }

  // DM — classId 무관, 참여분 전부.
  const dmChannels = await prisma.channel.findMany({
    where: { type: 'DM', name: { contains: userId } },
    select: { id: true },
  });
  for (const dm of dmChannels) channelIds.push(dm.id);

  const uniqueIds = [...new Set(channelIds)];
  if (uniqueIds.length === 0) {
    return NextResponse.json({ data: [] });
  }

  const readStates = await prisma.channelReadState.findMany({
    where: { userId, channelId: { in: uniqueIds } },
    select: { channelId: true, lastReadAt: true },
  });
  const readMap = new Map(readStates.map((rs) => [rs.channelId, rs.lastReadAt]));

  const unreadCounts = await Promise.all(
    uniqueIds.map(async (channelId) => {
      const lastReadAt = readMap.get(channelId);
      const count = lastReadAt
        ? await prisma.message.count({ where: { channelId, deletedAt: null, createdAt: { gt: lastReadAt } } })
        : await prisma.message.count({ where: { channelId, deletedAt: null } });
      return { channelId, unreadCount: count };
    }),
  );

  return NextResponse.json({ data: unreadCounts });
});
