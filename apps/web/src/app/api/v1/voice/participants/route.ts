import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';
import { withErrorHandler } from '@/lib/api-error';

/**
 * GET /api/v1/voice/participants?ids=a,b,c — 여러 음성 채널의 참가자를 **한 번에** 조회.
 * 사이드바가 채널마다 단건 호출(N요청)하던 것을 1요청으로 합쳐 새로고침 시 요청 폭주를 줄인다.
 * 응답: { data: { [channelId]: Participant[] } } — 접근 가능한 채널만 키로 포함.
 * 접근 판정은 단건 라우트와 동일(미enroll·비공개 비멤버 제외).
 */
export const GET = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const url = new URL(req.url);
  const ids = (url.searchParams.get('ids') ?? '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 50);
  if (ids.length === 0) {
    return NextResponse.json({ data: {} });
  }

  const channels = await prisma.channel.findMany({
    where: { id: { in: ids }, type: 'VOICE' },
    select: { id: true, classId: true, isPrivate: true },
  });
  if (channels.length === 0) {
    return NextResponse.json({ data: {} });
  }

  const isAdmin = session.user.role === 'ADMIN';
  const classIds = [...new Set(channels.map((c) => c.classId))];
  const privateIds = channels.filter((c) => c.isPrivate).map((c) => c.id);

  // enrollment(클래스별)·비공개 채널 멤버십을 배치로 받아 채널마다 직렬 쿼리 제거.
  const [enrollments, members] = await Promise.all([
    prisma.enrollment.findMany({
      where: { userId: session.user.id, classId: { in: classIds } },
      select: { classId: true, role: true },
    }),
    privateIds.length > 0 && !isAdmin
      ? prisma.channelMember.findMany({
          where: { userId: session.user.id, channelId: { in: privateIds } },
          select: { channelId: true },
        })
      : Promise.resolve([] as { channelId: string }[]),
  ]);
  const roleByClass = new Map(enrollments.map((e) => [e.classId, e.role]));
  const memberSet = new Set(members.map((m) => m.channelId));

  const accessibleIds = channels
    .filter((c) => {
      const role = roleByClass.get(c.classId);
      if (!role && !isAdmin) return false; // 미enroll(ADMIN 제외)
      if (!c.isPrivate) return true;
      if (isAdmin) return true;
      if (role && isManagementRole(role)) return true;
      return memberSet.has(c.id);
    })
    .map((c) => c.id);

  const participants = accessibleIds.length > 0
    ? await prisma.voiceParticipant.findMany({
        where: { channelId: { in: accessibleIds } },
        include: { user: { select: { id: true, name: true, avatarUrl: true } } },
        orderBy: { joinedAt: 'asc' },
      })
    : [];

  const data: Record<string, { userId: string; userName: string; avatarUrl: string | null; joinedAt: string }[]> = {};
  for (const id of accessibleIds) data[id] = [];
  for (const p of participants) {
    data[p.channelId]?.push({
      userId: p.user.id,
      userName: p.user.name,
      avatarUrl: p.user.avatarUrl,
      joinedAt: p.joinedAt.toISOString(),
    });
  }

  return NextResponse.json({ data });
});
