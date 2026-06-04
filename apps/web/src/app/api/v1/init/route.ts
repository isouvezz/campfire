import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canManageChannelMeta, canAccessChannelContent } from '@/lib/permissions/channel-access';
import { getBlockedUserIds } from '@/lib/blocks';

/**
 * 초기 로딩 API — 클래스 목록 + 지정 클래스(또는 첫 클래스)의 채널 목록을 한 번에 반환.
 * 새로고침 시 워터폴(클래스→채널→메시지)을 줄여 체감 속도 개선.
 *
 * ?classId=<id> — URL 진입 클래스의 채널을 바로 반환. 미지정·미enroll 시 enrollments[0] fallback.
 */
export const GET = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const url = new URL(req.url);
  const requestedClassId = url.searchParams.get('classId');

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
    cameraCaptureEnabled: e.class.cameraCaptureEnabled,
  }));

  let channels: {
    id: string; classId: string; name: string; description: string | null;
    type: string; isPrivate: boolean; allowManagerBypass: boolean; canAccessContent: boolean;
    position: number; categoryId: string | null; createdAt: string;
  }[] = [];

  if (enrollments.length > 0) {
    const targetEnrollment = requestedClassId
      ? enrollments.find((e) => e.classId === requestedClassId) ?? enrollments[0]!
      : enrollments[0]!;
    const targetClassId = targetEnrollment.classId;

    const rawChannels = await prisma.channel.findMany({
      where: { classId: targetClassId, type: { not: 'DM' } },
      orderBy: { position: 'asc' },
    });

    for (const ch of rawChannels) {
      const channelMeta = { isPrivate: ch.isPrivate, allowManagerBypass: ch.allowManagerBypass };
      const canMeta = await canManageChannelMeta({
        channelId: ch.id, userId: session.user.id, classId: ch.classId,
        enrollment: targetEnrollment, userRole: session.user.role, channel: channelMeta,
      });
      if (!canMeta) continue;
      const canContent = await canAccessChannelContent({
        channelId: ch.id, userId: session.user.id, classId: ch.classId,
        enrollment: targetEnrollment, userRole: session.user.role, channel: channelMeta,
      });
      channels.push({
        id: ch.id, classId: ch.classId, name: ch.name, description: ch.description,
        type: ch.type, isPrivate: ch.isPrivate, allowManagerBypass: ch.allowManagerBypass,
        canAccessContent: canContent, position: ch.position, categoryId: ch.categoryId,
        createdAt: ch.createdAt.toISOString(),
      });
    }
  }

  const blockedUserIds = await getBlockedUserIds(session.user.id);

  const res = NextResponse.json({ data: { classes, channels, blockedUserIds } });
  res.headers.set('Cache-Control', 'private, no-cache');
  return res;
});
