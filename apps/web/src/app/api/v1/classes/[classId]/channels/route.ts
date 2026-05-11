import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';
import { canManageChannelMeta, canAccessChannelContent } from '@/lib/permissions/channel-access';

export const GET = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });

  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }

  const rawChannels = await prisma.channel.findMany({
    where: {
      classId,
      type: { not: 'DM' },
    },
    orderBy: { position: 'asc' },
    select: {
      id: true,
      classId: true,
      name: true,
      description: true,
      type: true,
      isPrivate: true,
      position: true,
      createdAt: true,
      allowManagerBypass: true,
    },
  });

  // 메타 권한으로 필터링 후 콘텐츠 접근 권한 계산
  const accessCtxBase = { userId: session.user.id, classId, enrollment, userRole: session.user.role };
  const filtered: Array<typeof rawChannels[number] & { canAccessContent: boolean }> = [];
  for (const ch of rawChannels) {
    const canMeta = await canManageChannelMeta({ ...accessCtxBase, channelId: ch.id });
    if (!canMeta) continue;
    const canContent = await canAccessChannelContent({ ...accessCtxBase, channelId: ch.id });
    filtered.push({ ...ch, canAccessContent: canContent });
  }

  // 사용자의 즐겨찾기 (channelId 기준 lookup)
  const channelIds = filtered.map((ch) => ch.id);
  const favorites = channelIds.length > 0
    ? await prisma.userChannelFavorite.findMany({
        where: { userId: session.user.id, channelId: { in: channelIds } },
        select: { channelId: true, position: true },
      })
    : [];
  const favoriteByChannel = new Map(favorites.map((f) => [f.channelId, f.position]));

  const data = filtered.map((ch) => ({
    id: ch.id,
    classId: ch.classId,
    name: ch.name,
    description: ch.description,
    type: ch.type,
    isPrivate: ch.isPrivate,
    position: ch.position,
    createdAt: ch.createdAt.toISOString(),
    isFavorited: favoriteByChannel.has(ch.id),
    favoritePosition: favoriteByChannel.get(ch.id),
    allowManagerBypass: ch.allowManagerBypass,
    canAccessContent: ch.canAccessContent,
  }));

  return NextResponse.json({ data });
});

export const POST = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { classId } = await params;

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });

  if (!enrollment || (!isManagementRole(enrollment.role) && session.user.role !== 'ADMIN')) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only instructors can create channels' } }, { status: 403 });
  }

  const body = await req.json() as { name?: string; description?: string; type?: string; isPrivate?: boolean };

  if (!body.name?.trim()) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Channel name required' } }, { status: 400 });
  }

  const type = body.type ?? 'TEXT';
  if (!['TEXT', 'VOICE', 'ANNOUNCEMENT'].includes(type)) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid channel type' } }, { status: 400 });
  }

  // 새 채널은 맨 뒤에 위치
  const lastChannel = await prisma.channel.findFirst({
    where: { classId },
    orderBy: { position: 'desc' },
    select: { position: true },
  });
  const newPosition = (lastChannel?.position ?? 0) + 1000;

  const channel = await prisma.channel.create({
    data: {
      classId,
      name: body.name.trim(),
      description: body.description?.trim() || null,
      type: type as 'TEXT' | 'VOICE' | 'ANNOUNCEMENT',
      isPrivate: body.isPrivate ?? false,
      position: newPosition,
      // 비공개 채널이면 생성자를 멤버로 자동 추가
      ...(body.isPrivate ? {
        members: { create: { userId: session.user.id } },
      } : {}),
    },
  });

  return NextResponse.json({
    data: {
      id: channel.id,
      classId: channel.classId,
      name: channel.name,
      description: channel.description,
      type: channel.type,
      isPrivate: channel.isPrivate,
      position: channel.position,
      createdAt: channel.createdAt.toISOString(),
    },
  }, { status: 201 });
});
