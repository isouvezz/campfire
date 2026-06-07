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
    isFavorited: boolean; favoritePosition?: number; isHidden: boolean;
  }[] = [];

  if (enrollments.length > 0) {
    const targetEnrollment = requestedClassId
      ? enrollments.find((e) => e.classId === requestedClassId) ?? enrollments[0]!
      : enrollments[0]!;
    const targetClassId = targetEnrollment.classId;

    const rawChannels = await prisma.channel.findMany({
      where: { classId: targetClassId, type: { notIn: ['DM', 'LECTURE'] }, isArchived: false },
      orderBy: { position: 'asc' },
    });

    // per-user 즐겨찾기/숨김 — /classes/:id/channels(이벤트 refetch 경로)와 동일하게 머지해야
    // 새로고침(초기 init 로드)과 refetch 간 isFavorited/isHidden 상태가 어긋나지 않는다.
    const chIds = rawChannels.map((c) => c.id);
    const [favorites, hides] = await Promise.all([
      chIds.length
        ? prisma.userChannelFavorite.findMany({
            where: { userId: session.user.id, channelId: { in: chIds } },
            select: { channelId: true, position: true },
          })
        : Promise.resolve([] as { channelId: string; position: number }[]),
      chIds.length
        ? prisma.channelHide.findMany({
            where: { userId: session.user.id, channelId: { in: chIds } },
            select: { channelId: true },
          })
        : Promise.resolve([] as { channelId: string }[]),
    ]);
    const favoriteByChannel = new Map(favorites.map((f) => [f.channelId, f.position]));
    const hiddenByChannel = new Set(hides.map((h) => h.channelId));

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
        isFavorited: favoriteByChannel.has(ch.id),
        favoritePosition: favoriteByChannel.get(ch.id),
        isHidden: hiddenByChannel.has(ch.id),
      });
    }
  }

  const blockedUserIds = await getBlockedUserIds(session.user.id);

  // 전체(모든 클래스) 비-기본 알림 레벨 — 클라 cross-class 게이팅용.
  const levelRows = await prisma.channelNotificationSetting.findMany({
    where: { userId: session.user.id, level: { in: ['ALL', 'NONE'] } },
    select: { channelId: true, level: true },
  });
  const channelLevels = levelRows.map((r) => ({ channelId: r.channelId, level: r.level }));

  const res = NextResponse.json({ data: { classes, channels, blockedUserIds, channelLevels } });
  res.headers.set('Cache-Control', 'private, no-cache');
  return res;
});
