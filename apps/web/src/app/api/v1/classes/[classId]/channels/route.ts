import { NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { isManagementRole } from '@campfire/shared';
import { canManageChannelMeta, canAccessChannelContent } from '@/lib/permissions/channel-access';

const CreateChannelSchema = z.object({
  name: z.string().min(1).max(50),
  type: z.enum(['TEXT', 'ANNOUNCEMENT', 'VOICE']),
  description: z.string().max(200).optional(),
  isPrivate: z.boolean().default(false),
  allowManagerBypass: z.boolean().default(true),
  initialMemberIds: z.array(z.string().min(1)).max(100).default([]),
  initialGroupIds: z.array(z.string().min(1)).max(20).default([]),
  categoryId: z.string().min(1).nullable().optional(),
});

export const GET = withErrorHandler(async (req: Request, { params }: { params: Promise<{ classId: string }> }) => {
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

  // includeArchived=true — 매니저/ADMIN만 허용, 일반 사용자에게는 무시
  const isManagerOrAdmin = session.user.role === 'ADMIN' || isManagementRole(enrollment.role);
  const url = new URL(req.url);
  const includeArchived = isManagerOrAdmin && url.searchParams.get('includeArchived') === 'true';

  const rawChannels = await prisma.channel.findMany({
    where: {
      classId,
      type: { notIn: ['DM', 'LECTURE'] },
      ...(includeArchived ? {} : { isArchived: false }),
    },
    orderBy: { position: 'asc' },
    select: {
      id: true,
      classId: true,
      name: true,
      description: true,
      type: true,
      isPrivate: true,
      isArchived: true,
      position: true,
      categoryId: true,
      createdAt: true,
      allowManagerBypass: true,
    },
  });

  // 메타 권한으로 필터링 후 콘텐츠 접근 권한 계산.
  // rawChannels에서 이미 isPrivate·allowManagerBypass select했으므로 각 채널 ch를 라이브러리에 직접 전달 — 중복 channel.findUnique 회피.
  const accessCtxBase = { userId: session.user.id, classId, enrollment, userRole: session.user.role };
  const filtered: Array<typeof rawChannels[number] & { canAccessContent: boolean }> = [];
  for (const ch of rawChannels) {
    const channelMeta = { isPrivate: ch.isPrivate, allowManagerBypass: ch.allowManagerBypass };
    const canMeta = await canManageChannelMeta({ ...accessCtxBase, channelId: ch.id, channel: channelMeta });
    if (!canMeta) continue;
    const canContent = await canAccessChannelContent({ ...accessCtxBase, channelId: ch.id, channel: channelMeta });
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

  // 사용자의 채널 알림 레벨 (행 없으면 기본 MENTIONS)
  const notifSettings = channelIds.length > 0
    ? await prisma.channelNotificationSetting.findMany({
        where: { userId: session.user.id, channelId: { in: channelIds } },
        select: { channelId: true, level: true },
      })
    : [];
  const notifByChannel = new Map(notifSettings.map((n) => [n.channelId, n.level]));

  const hides = channelIds.length > 0
    ? await prisma.channelHide.findMany({
        where: { userId: session.user.id, channelId: { in: channelIds } },
        select: { channelId: true },
      })
    : [];
  const hiddenByChannel = new Set(hides.map((h) => h.channelId));

  const data = filtered.map((ch) => ({
    id: ch.id,
    classId: ch.classId,
    name: ch.name,
    description: ch.description,
    type: ch.type,
    isPrivate: ch.isPrivate,
    isArchived: ch.isArchived,
    position: ch.position,
    categoryId: ch.categoryId,
    createdAt: ch.createdAt.toISOString(),
    isFavorited: favoriteByChannel.has(ch.id),
    notifLevel: notifByChannel.get(ch.id) ?? 'MENTIONS',
    isHidden: hiddenByChannel.has(ch.id),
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

  const rawBody = await req.json() as unknown;
  const parsed = CreateChannelSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid request body' } },
      { status: 400 },
    );
  }

  let result: { channel: Awaited<ReturnType<typeof prisma.channel.create>>; skippedMemberIds: string[] };
  try {
    // 카테고리 검증 — 동일 클래스 소속만 허용
    const requestedCategoryId = parsed.data.categoryId ?? null;
    if (requestedCategoryId) {
      const cat = await prisma.channelCategory.findUnique({
        where: { id: requestedCategoryId },
        select: { classId: true },
      });
      if (!cat || cat.classId !== classId) {
        return NextResponse.json(
          { error: { code: 'BAD_REQUEST', message: 'categoryId does not belong to this class' } },
          { status: 400 },
        );
      }
    }

    result = await prisma.$transaction(async (tx) => {
      // 새 채널은 맨 뒤에 위치 — tx 안에서 읽어야 동시 생성 race 방지
      const lastChannel = await tx.channel.findFirst({
        where: { classId },
        orderBy: { position: 'desc' },
        select: { position: true },
      });
      const nextPosition = (lastChannel?.position ?? 0) + 1000;

      const channel = await tx.channel.create({
        data: {
          classId,
          name: parsed.data.name.trim(),
          description: parsed.data.description?.trim() || null,
          type: parsed.data.type,
          isPrivate: parsed.data.isPrivate,
          allowManagerBypass: parsed.data.isPrivate ? parsed.data.allowManagerBypass : true,
          position: nextPosition,
          categoryId: requestedCategoryId,
        },
      });

      // 비공개 채널이면 생성자를 멤버로 자동 추가
      const creatorMemberIds = parsed.data.isPrivate ? new Set([session.user.id]) : new Set<string>();

      // 멤버: 클래스 enrollment 보유한 user만 허용
      const allRequestedMemberIds = [
        ...parsed.data.initialMemberIds,
        ...(parsed.data.isPrivate ? [session.user.id] : []),
      ];
      const uniqueRequestedMemberIds = [...new Set(allRequestedMemberIds)];

      const validMembers = uniqueRequestedMemberIds.length > 0
        ? await tx.enrollment.findMany({
            where: { classId, userId: { in: uniqueRequestedMemberIds } },
            select: { userId: true },
          })
        : [];
      const validMemberIds = new Set(validMembers.map((m) => m.userId));

      // creatorMemberIds가 enrollment에 없더라도 명시적으로 추가 (강사는 항상 enrolled)
      for (const id of creatorMemberIds) {
        validMemberIds.add(id);
      }

      const skippedMemberIds = parsed.data.initialMemberIds.filter((id: string) => !validMemberIds.has(id));

      if (validMemberIds.size > 0) {
        await tx.channelMember.createMany({
          data: [...validMemberIds].map((userId) => ({ channelId: channel.id, userId })),
          skipDuplicates: true,
        });
      }

      // 그룹: 클래스 소속 group만 허용
      if (parsed.data.initialGroupIds.length > 0) {
        const validGroups = await tx.group.findMany({
          where: { classId, id: { in: parsed.data.initialGroupIds } },
          select: { id: true },
        });
        if (validGroups.length !== parsed.data.initialGroupIds.length) {
          throw new Error('INVALID_GROUP_IDS');
        }
        await tx.channelGroup.createMany({
          data: validGroups.map((g) => ({ channelId: channel.id, groupId: g.id })),
        });
      }

      return { channel, skippedMemberIds };
    }, { isolationLevel: 'Serializable' });
  } catch (err) {
    if (err instanceof Error && err.message === 'INVALID_GROUP_IDS') {
      return NextResponse.json(
        { error: { code: 'BAD_REQUEST', message: 'Some groupIds do not belong to this class' } },
        { status: 400 },
      );
    }
    throw err;
  }

  return NextResponse.json({
    data: {
      ...result.channel,
      createdAt: result.channel.createdAt.toISOString(),
      skippedMemberIds: result.skippedMemberIds,
    },
  }, { status: 201 });
});
