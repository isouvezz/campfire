import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { getEmitter } from '@/lib/socket-emitter';
import { resolveAlexBotId } from '@/lib/alex-bot';
import { buildDmChannelName, unknownUserFallback } from '../_lib';

/**
 * ALEX(AI 튜터)와의 DM을 시작(또는 기존 채널 재사용)한다.
 *
 * 일반 DM(POST /api/v1/dm)과 달리 ALEX는 enrollment가 없어 users/search에 노출되지 않으므로
 * 클라이언트가 봇 id를 알 수 없다. 그래서 서버가 봇을 resolve해 DM을 find-or-create하고
 * channelId를 반환하는 전용 진입점을 둔다.
 *
 * DM 채널 생성 규약은 dm/route.ts POST와 동일: type='DM', name='dm:{min}:{max}',
 * isPrivate=true, allowManagerBypass=false, 두 참가자를 channelMember로 등록.
 * (봇 대상이므로 타깃 enrollment·검색은 불필요. classId는 생성자의 첫 enrollment 사용.)
 */

/**
 * ALEX 봇 정보 + (있으면) 기존 DM 채널 id를 반환한다. **채널을 생성하지 않는다(읽기 전용).**
 * 사이드바가 "ALEX" 항목을 대화 시작 전에도 일반 DM과 동일한 모양(아바타+이름)으로 항상 렌더하기 위함.
 * 봇 미설정 시 data:null → 클라이언트는 항목을 렌더하지 않음(graceful).
 */
export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const alexId = await resolveAlexBotId();
  if (!alexId || alexId === session.user.id) {
    return NextResponse.json({ data: null });
  }

  const bot = await prisma.user.findUnique({
    where: { id: alexId },
    select: { id: true, name: true, avatarUrl: true },
  });
  if (!bot) {
    return NextResponse.json({ data: null });
  }

  const dmName = buildDmChannelName(session.user.id, alexId);
  const channel = await prisma.channel.findFirst({
    where: { type: 'DM', name: dmName },
    select: { id: true },
  });

  return NextResponse.json({ data: { bot, channelId: channel?.id ?? null } });
});

export const POST = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const alexId = await resolveAlexBotId();
  if (!alexId) {
    return NextResponse.json(
      { error: { code: 'NOT_CONFIGURED', message: 'ALEX bot is not configured' } },
      { status: 503 },
    );
  }
  if (alexId === session.user.id) {
    return NextResponse.json(
      { error: { code: 'VALIDATION_ERROR', message: 'Cannot DM yourself' } },
      { status: 400 },
    );
  }

  const dmName = buildDmChannelName(session.user.id, alexId);

  let channel = await prisma.channel.findFirst({ where: { type: 'DM', name: dmName } });

  if (!channel) {
    const sharedEnrollment = await prisma.enrollment.findFirst({
      where: { userId: session.user.id },
      select: { classId: true },
    });
    if (!sharedEnrollment) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'No class enrollment' } }, { status: 403 });
    }

    // 동시 요청 시 중복 생성 방지: create 실패 → 기존 채널 조회로 폴백.
    try {
      channel = await prisma.channel.create({
        data: {
          name: dmName,
          type: 'DM',
          classId: sharedEnrollment.classId,
          isPrivate: true,
          allowManagerBypass: false,
          members: {
            create: [{ userId: session.user.id }, { userId: alexId }],
          },
        },
      });

      // 새 DM 생성 알림 — 두 참가자의 user 룸으로 dm:created 발신 (dm/route.ts와 동일 패턴).
      try {
        const emitter = await getEmitter();
        for (const uid of [session.user.id, alexId]) {
          emitter.to(`user:${uid}`).emit('dm:created', { channelId: channel.id });
        }
      } catch (err) {
        console.error('[dm/alex POST] dm:created emit failed:', err);
      }
    } catch {
      channel = await prisma.channel.findFirst({ where: { type: 'DM', name: dmName } });
      if (!channel) {
        return NextResponse.json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to create DM' } }, { status: 500 });
      }
    }
  }

  const otherUser = await prisma.user.findUnique({
    where: { id: alexId },
    select: { id: true, name: true, avatarUrl: true },
  });

  return NextResponse.json(
    {
      data: {
        channelId: channel.id,
        otherUser: otherUser ?? unknownUserFallback(alexId),
      },
    },
    { status: 201 },
  );
});
