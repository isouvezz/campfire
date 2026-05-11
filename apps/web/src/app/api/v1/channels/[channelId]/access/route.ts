import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { canManageChannelMeta, canAccessChannelContent } from '@/lib/permissions/channel-access';

export const GET = withErrorHandler(async (
  _req: Request, { params }: { params: Promise<{ channelId: string }> },
) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }
  const { channelId } = await params;

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { id: true, classId: true, isPrivate: true, allowManagerBypass: true },
  });
  if (!channel) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Channel not found' } }, { status: 404 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
    select: { role: true },
  });
  // 멤버 리스트 조회는 콘텐츠 권한자(채널을 실제로 사용하는 사용자) + 메타 권한자(관리자) 모두 허용.
  // 메타 단독 — bypass=false 채널을 통제하기 위한 운영자.
  // 콘텐츠 단독 — 일반 멤버가 "이 채널에 누가 있나" read-only로 확인.
  const [canMeta, canContent] = await Promise.all([
    canManageChannelMeta({
      channelId, userId: session.user.id, classId: channel.classId,
      enrollment, userRole: session.user.role,
    }),
    canAccessChannelContent({
      channelId, userId: session.user.id, classId: channel.classId,
      enrollment, userRole: session.user.role,
    }),
  ]);
  if (!canMeta && !canContent) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Cannot view access list' } }, { status: 403 });
  }

  const [members, groups] = await Promise.all([
    prisma.channelMember.findMany({
      where: { channelId },
      include: { user: { select: { id: true, name: true, avatarUrl: true } } },
    }),
    prisma.channelGroup.findMany({
      where: { channelId },
      include: {
        group: {
          select: {
            id: true, name: true, slug: true,
            _count: { select: { members: true } },
          },
        },
      },
    }),
  ]);

  return NextResponse.json({
    data: {
      members: members.map((m) => ({
        id: m.user.id, name: m.user.name, avatarUrl: m.user.avatarUrl,
      })),
      groups: groups.map((g) => ({
        id: g.group.id, name: g.group.name, slug: g.group.slug,
        memberCount: g.group._count.members,
      })),
      allowManagerBypass: channel.allowManagerBypass,
      isPrivate: channel.isPrivate,
    },
  });
});
