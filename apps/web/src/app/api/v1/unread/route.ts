import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canAccessChannelContent } from '@/lib/permissions/channel-access';
import { resolveUnreadSince } from '@/lib/unread-baseline';
import { getLectureBotId } from '@/lib/lecture-system-message';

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
    select: { classId: true, role: true, enrolledAt: true },
  });
  const enrolledAtByClass = new Map(enrollments.map((e) => [e.classId, e.enrolledAt]));

  const channelIds: string[] = [];
  const classIdByChannel = new Map<string, string>();

  for (const e of enrollments) {
    const candidates = await prisma.channel.findMany({
      where: { classId: e.classId, type: { notIn: ['DM'] }, isArchived: false },
      select: { id: true, isPrivate: true, allowManagerBypass: true, classId: true },
    });
    for (const ch of candidates) {
      const allowed = await canAccessChannelContent({
        channelId: ch.id,
        userId,
        classId: ch.classId,
        enrollment: { role: e.role },
        userRole: session.user.role,
        channel: { isPrivate: ch.isPrivate, allowManagerBypass: ch.allowManagerBypass, isArchived: false },
      });
      if (allowed) { channelIds.push(ch.id); classIdByChannel.set(ch.id, ch.classId); }
    }
  }

  // DM — classId 무관, 참여분 전부.
  const dmChannels = await prisma.channel.findMany({
    where: { type: 'DM', name: { contains: userId } },
    select: { id: true },
  });
  const dmIdSet = new Set(dmChannels.map((dm) => dm.id));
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

  const memberRows = await prisma.channelMember.findMany({
    where: { userId, channelId: { in: uniqueIds } },
    select: { channelId: true, createdAt: true },
  });
  const memberMap = new Map(memberRows.map((m) => [m.channelId, m.createdAt]));

  // 강의 개폐 시스템 메시지(강의 봇)는 hasUnread 집계에서 제외(채팅 미참여자 뱃지 누적 방지).
  const lectureBotId = await getLectureBotId();
  const excludeBot = lectureBotId ? { userId: { not: lectureBotId } } : {};

  // 채널별 신호 분리:
  // - hasUnread: lastReadAt 이후 메시지 존재 여부(흰/볼드용).
  // - mentionCount: 멘션(GROUP/USER) 알림 중 메시지 createdAt > lastReadAt 수(빨강 배지용).
  //   DM은 멘션 개념 없이 메시지 전수가 카운트(항상 카운트).
  const data = await Promise.all(
    uniqueIds.map(async (channelId) => {
      const channelClassId = classIdByChannel.get(channelId);
      const since = resolveUnreadSince({
        lastReadAt: readMap.get(channelId) ?? null,
        channelMemberCreatedAt: memberMap.get(channelId) ?? null,
        enrolledAt: channelClassId ? (enrolledAtByClass.get(channelClassId) ?? null) : null,
      });
      const msgWhere = since
        ? { channelId, deletedAt: null, createdAt: { gt: since }, ...excludeBot }
        : { channelId, deletedAt: null, ...excludeBot };
      const msgCount = await prisma.message.count({ where: msgWhere });
      const hasUnread = msgCount > 0;

      if (dmIdSet.has(channelId)) {
        return { channelId, hasUnread, mentionCount: msgCount, classId: null };
      }

      const mentionCount = await prisma.notification.count({
        where: {
          userId,
          channelId,
          type: { in: ['GROUP_MENTION', 'USER_MENTION'] },
          // 허브에서 멘션을 읽으면(isRead=true) 사이드바 빨강 카운트도 즉시 감소(슬랙식).
          // createdAt>since와 AND이라 채널 열기(lastReadAt 전진+read 라우트의 isRead=true)·
          // 레거시 lastReadAt-읽음(createdAt<=since, isRead=false)도 카운트되지 않아 발산 없음.
          isRead: false,
          message: since
            ? { deletedAt: null, createdAt: { gt: since } }
            : { deletedAt: null },
        },
      });
      return { channelId, hasUnread, mentionCount, classId: channelClassId ?? null };
    }),
  );

  return NextResponse.json({ data });
});
