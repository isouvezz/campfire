import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { resolveUnreadSince } from '@/lib/unread-baseline';
import { getLectureBotId } from '@/lib/lecture-system-message';

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });

  const isAdmin = session.user.role === 'ADMIN';

  // 요청자가 해당 클래스에 등록되어 있는지 확인
  if (!enrollment && !isAdmin) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }

  const candidateChannels = await prisma.channel.findMany({
    where: { classId, type: { notIn: ['DM'] }, isArchived: false },
    take: 100,
    select: { id: true, isPrivate: true, allowManagerBypass: true, classId: true },
  });

  const channels: { id: string }[] = [];
  for (const ch of candidateChannels) {
    const allowed = await canAccessChannelContent({
      channelId: ch.id, userId: session.user.id, classId: ch.classId,
      enrollment, userRole: session.user.role,
    });
    if (allowed) channels.push({ id: ch.id });
  }

  // DM 채널은 classId와 무관하게 사용자가 참여 중인 것을 모두 포함 — 사이드바 DM 영역의
  // unread badge가 새로고침 후에도 복원되어야 함 (이전엔 in-memory 카운트만 있어 소실).
  const dmChannels = await prisma.channel.findMany({
    where: { type: 'DM', name: { contains: session.user.id } },
    take: 100,
    select: { id: true },
  });

  const dmIdSet = new Set(dmChannels.map((c) => c.id));
  const channelIds = [...channels.map((c) => c.id), ...dmChannels.map((c) => c.id)];

  if (channelIds.length === 0) {
    return NextResponse.json({ data: [] });
  }

  const readStates = await prisma.channelReadState.findMany({
    where: { userId: session.user.id, channelId: { in: channelIds } },
    select: { channelId: true, lastReadAt: true },
  });

  const readMap = new Map(readStates.map((rs) => [rs.channelId, rs.lastReadAt]));

  // 비공개 채널 직접 멤버로 추가된 시각 — 읽음 기록이 없을 때 기준선 후보.
  const memberRows = await prisma.channelMember.findMany({
    where: { userId: session.user.id, channelId: { in: channelIds } },
    select: { channelId: true, createdAt: true },
  });
  const memberMap = new Map(memberRows.map((m) => [m.channelId, m.createdAt]));

  // 강의 개폐 시스템 메시지(강의 봇)는 unread 집계에서 제외 — 채팅 미참여자에게 봇 메시지가 뱃지로 쌓이지 않게.
  const lectureBotId = await getLectureBotId();
  const excludeBot = lectureBotId ? { userId: { not: lectureBotId } } : {};

  // 채널별 안읽음 수를 병렬로 1회 쿼리씩 (N+1 제거 — lastReadAt 직접 사용)
  const unreadCounts = await Promise.all(
    channelIds.map(async (channelId) => {
      const since = resolveUnreadSince({
        lastReadAt: readMap.get(channelId) ?? null,
        channelMemberCreatedAt: memberMap.get(channelId) ?? null,
        enrolledAt: dmIdSet.has(channelId) ? null : (enrollment?.enrolledAt ?? null),
      });
      const count = await prisma.message.count({
        where: since
          ? { channelId, deletedAt: null, createdAt: { gt: since }, ...excludeBot }
          : { channelId, deletedAt: null, ...excludeBot },
      });
      return { channelId, unreadCount: count };
    }),
  );

  return NextResponse.json({ data: unreadCounts });
});
