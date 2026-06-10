import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { getEmitter } from '@/lib/socket-emitter';
import { isBlockedBy, getBlockedUserIds } from '@/lib/blocks';
import { resolveAlexBotId } from '@/lib/alex-bot';
import {
  buildChannelUserMap,
  buildDmChannelName,
  buildDmListItem,
  buildHiddenIdsNotInClause,
  buildLastMessageMap,
  computeReactivateIds,
  computeRemainingHiddenIds,
  uniqueOtherUserIds,
  unknownUserFallback,
  validateCreateDmInput,
} from './_lib';

// DM 목록 조회
export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const userId = session.user.id;

  // 본인이 hide한 DM + auto-reactivate cleanup
  // spec: docs/superpowers/specs/2026-05-08-dm-leave-design.md
  const hides = await prisma.dmHide.findMany({
    where: { userId },
    select: { channelId: true, hiddenAt: true },
  });

  let hiddenChannelIds = new Set<string>();
  if (hides.length > 0) {
    const lastMessages = await prisma.message.groupBy({
      by: ['channelId'],
      where: {
        channelId: { in: hides.map((h) => h.channelId) },
        deletedAt: null,
      },
      _max: { createdAt: true },
    });

    const lastMap = buildLastMessageMap(lastMessages);
    const reactivateIds = computeReactivateIds(hides, lastMap);

    if (reactivateIds.length > 0) {
      await prisma.dmHide.deleteMany({
        where: { userId, channelId: { in: reactivateIds } },
      });
    }

    hiddenChannelIds = computeRemainingHiddenIds(hides, reactivateIds);
  }

  // 내가 참여한 DM 채널 조회 (DM 채널은 classId가 없으므로 특별 처리)
  // DM 채널명은 "dm:{userId1}:{userId2}" 형태로 저장
  const channels = await prisma.channel.findMany({
    where: {
      type: 'DM',
      name: { contains: userId },
      ...buildHiddenIdsNotInClause(hiddenChannelIds),
    },
    orderBy: { createdAt: 'desc' },
    include: {
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { id: true, content: true, createdAt: true },
      },
    },
  });

  // 상대방 ID 추출 + 배치 조회 (N+1 방지)
  const channelUserMap = buildChannelUserMap(channels, userId);
  const userIds = uniqueOtherUserIds(channelUserMap);
  const users = userIds.length > 0
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, avatarUrl: true } })
    : [];
  const userMap = new Map(users.map((u) => [u.id, u]));

  // ALEX(AI 튜터) DM은 전용 진입점(/api/v1/dm/alex 버튼)으로만 접근 — 일반 DM 목록엔 노출하지 않는다.
  const alexBotId = await resolveAlexBotId();

  // 차단한 상대와의 DM은 목록에서 제외(단방향 숨김: lastMessage preview 누출 차단). 차단 0명이면 no-op.
  // 사이드바 DM 목록도 이 라우트를 공유 — 차단=메시지 숨김+DM 거부 모델과 일관(차단 DM 비노출).
  const blockedUserIds = new Set(await getBlockedUserIds(userId));

  const data = channels
    .map((ch) => {
      const otherUserId = channelUserMap.get(ch.id);
      if (!otherUserId) return null;
      if (alexBotId && otherUserId === alexBotId) return null;
      if (blockedUserIds.has(otherUserId)) return null;
      const otherUser = userMap.get(otherUserId) ?? unknownUserFallback(otherUserId);
      return buildDmListItem({
        channelId: ch.id,
        otherUser,
        lastMessage: ch.messages[0] ?? null,
        channelCreatedAt: ch.createdAt,
      });
    })
    .filter(Boolean);

  return NextResponse.json({ data });
});

// DM 채널 생성 (또는 기존 반환)
export const POST = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = (await req.json()) as { targetUserId?: string };
  const validated = validateCreateDmInput(body, session.user.id);
  if (!validated.ok) {
    return NextResponse.json(
      { error: { code: validated.code, message: validated.message } },
      { status: validated.status },
    );
  }

  // 차단 가드: 상대가 나(발신자)를 차단했으면 DM 전송 거부
  if (await isBlockedBy(validated.targetUserId, session.user.id)) {
    return NextResponse.json(
      { error: { code: 'BLOCKED', message: '차단되어 메시지를 보낼 수 없습니다' } },
      { status: 403 },
    );
  }

  // 이미 존재하는 DM 채널 확인
  const dmName = buildDmChannelName(session.user.id, validated.targetUserId);

  let channel = await prisma.channel.findFirst({
    where: { type: 'DM', name: dmName },
  });

  if (!channel) {
    // DM 채널은 class 없이 생성 (classId를 nullable로 변경 필요하지만,
    // 현재 스키마에서 classId는 필수이므로 임시로 첫 번째 공유 클래스 사용)
    const sharedEnrollment = await prisma.enrollment.findFirst({
      where: { userId: session.user.id },
      select: { classId: true },
    });

    if (!sharedEnrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No class enrollment' } }, { status: 403 });
    }

    // 동시 요청 시 중복 생성 방지: create 실패 시 기존 채널 반환.
    // DM은 두 참가자만 접근해야 하므로 isPrivate=true + allowManagerBypass=false +
    // channelMember rows로 참가자 등록. canAccessChannelContent의 explicit access 경로로 통과.
    // (구 DM 채널은 별도 backfill migration으로 동일 상태로 변경 — 그래야 isPrivate=false였던
    // 레거시 DM도 보호.)
    try {
      channel = await prisma.channel.create({
        data: {
          name: dmName,
          type: 'DM',
          classId: sharedEnrollment.classId,
          isPrivate: true,
          allowManagerBypass: false,
          members: {
            create: [
              { userId: session.user.id },
              { userId: validated.targetUserId },
            ],
          },
        },
      });

      // 새 DM 생성 알림 — 두 참가자의 user 룸으로 dm:created 발신.
      // 상대방은 init 이후 생긴 이 DM 룸에 미가입 상태이므로, 클라(useMessages handleDmCreated)가
      // 이를 받아 새 DM 소켓 룸 join + DM 목록 갱신 → 첫 메시지부터 실시간 반영.
      // (채널의 channel:created 전파와 동일 패턴. emit 실패해도 생성은 성공으로 응답.)
      try {
        const emitter = await getEmitter();
        for (const uid of [session.user.id, validated.targetUserId]) {
          emitter.to(`user:${uid}`).emit('dm:created', { channelId: channel.id });
        }
      } catch (err) {
        console.error('[dm POST] dm:created emit failed:', err);
      }
    } catch {
      // 다른 요청이 먼저 생성한 경우 → 기존 채널 조회
      channel = await prisma.channel.findFirst({
        where: { type: 'DM', name: dmName },
      });
      if (!channel) {
        return NextResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to create DM' } }, { status: 500 });
      }
    }
  }

  const otherUser = await prisma.user.findUnique({
    where: { id: validated.targetUserId },
    select: { id: true, name: true },
  });

  return NextResponse.json({
    data: {
      channelId: channel.id,
      otherUser: otherUser ?? unknownUserFallback(validated.targetUserId),
    },
  }, { status: 201 });
});
