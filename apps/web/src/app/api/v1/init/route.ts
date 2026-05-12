import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canManageChannelMeta, canAccessChannelContent } from '@/lib/permissions/channel-access';

/**
 * 초기 로딩 API — 클래스 목록 + 첫 클래스의 채널 목록을 한 번에 반환.
 * 새로고침 시 워터폴(클래스→채널→메시지)을 줄여 체감 속도 개선.
 */
export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  // 클래스 목록 + 첫 클래스 채널을 병렬 조회
  const enrollments = await prisma.enrollment.findMany({
    where: { userId: session.user.id },
    include: { class: true },
    orderBy: { class: { createdAt: 'asc' } },
  });

  const classes = enrollments.map((e) => ({
    classId: e.class.id,
    role: e.role,
    className: e.class.name,
    description: e.class.description,
    colorPreset: e.class.colorPreset,
  }));

  // 첫 클래스의 채널 목록도 같이 가져옴 — 새 권한 라이브러리(canManageChannelMeta/canAccessChannelContent)
  // 사용. 그룹 멤버 STUDENT가 새로고침 시 비밀 채널이 사이드바에서 사라지던 회귀 fix.
  let channels: {
    id: string; classId: string; name: string; description: string | null;
    type: string; isPrivate: boolean; allowManagerBypass: boolean; canAccessContent: boolean;
    position: number; createdAt: string;
  }[] = [];

  if (enrollments.length > 0) {
    const firstClassId = enrollments[0]!.classId;
    const firstEnrollment = enrollments[0]!;

    const rawChannels = await prisma.channel.findMany({
      where: { classId: firstClassId, type: { not: 'DM' } },
      orderBy: { position: 'asc' },
    });

    for (const ch of rawChannels) {
      const channelMeta = { isPrivate: ch.isPrivate, allowManagerBypass: ch.allowManagerBypass };
      const canMeta = await canManageChannelMeta({
        channelId: ch.id, userId: session.user.id, classId: ch.classId,
        enrollment: firstEnrollment, userRole: session.user.role, channel: channelMeta,
      });
      if (!canMeta) continue;
      const canContent = await canAccessChannelContent({
        channelId: ch.id, userId: session.user.id, classId: ch.classId,
        enrollment: firstEnrollment, userRole: session.user.role, channel: channelMeta,
      });
      channels.push({
        id: ch.id, classId: ch.classId, name: ch.name, description: ch.description,
        type: ch.type, isPrivate: ch.isPrivate, allowManagerBypass: ch.allowManagerBypass,
        canAccessContent: canContent, position: ch.position,
        createdAt: ch.createdAt.toISOString(),
      });
    }
  }

  const res = NextResponse.json({ data: { classes, channels } });
  res.headers.set('Cache-Control', 'private, no-cache');
  return res;
});
