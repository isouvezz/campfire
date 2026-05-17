import { NextResponse } from 'next/server';
import { AccessToken, TrackSource } from 'livekit-server-sdk';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { env } from '@/lib/env';
import { isManagementRole } from '@campfire/shared';

export const POST = withErrorHandler(async (_req: Request, { params }: { params: Promise<{ channelId: string }> }) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const { channelId } = await params;

  const channel = await prisma.channel.findUnique({
    where: { id: channelId },
    select: { classId: true, type: true, name: true, isPrivate: true },
  });

  if (!channel || channel.type !== 'VOICE') {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Voice channel not found' } }, { status: 404 });
  }

  // enrollment 확인
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: channel.classId } },
  });

  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  if (channel.isPrivate && !isManagementRole(enrollment.role) && session.user.role !== 'ADMIN') {
    const member = await prisma.channelMember.findUnique({
      where: { channelId_userId: { channelId, userId: session.user.id } },
    });
    if (!member) {
      return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not a member of this private channel' } }, { status: 403 });
    }
  }

  // 참여자 등록
  await prisma.voiceParticipant.upsert({
    where: { channelId_userId: { channelId, userId: session.user.id } },
    update: { joinedAt: new Date() },
    create: { channelId, userId: session.user.id },
  });

  // VOICE_CHANNEL dwell session — Phase 4a 모니터링용. exclusive: 같은 사용자의 다른
  // 음성 채널 활성 row close 후 신규 open. webhook과 달리 web REST에서 직접 prisma 호출.
  try {
    await prisma.$transaction(async (tx) => {
      const existing = await tx.dwellSession.findFirst({
        where: { userId: session.user.id, type: 'VOICE_CHANNEL', targetId: channelId, endedAt: null },
      });
      if (existing) return;
      await tx.dwellSession.updateMany({
        where: { userId: session.user.id, type: 'VOICE_CHANNEL', endedAt: null, NOT: { targetId: channelId } },
        data: { endedAt: new Date() },
      });
      await tx.dwellSession.create({
        data: { userId: session.user.id, classId: channel.classId, type: 'VOICE_CHANNEL', targetId: channelId },
      });
    }, { isolationLevel: 'ReadCommitted' });
  } catch (e) {
    console.error('[voice-join] dwell hook failed', e);
  }

  // LiveKit 토큰 생성
  let apiKey: string;
  let apiSecret: string;
  try {
    apiKey = env.livekit.apiKey();
    apiSecret = env.livekit.apiSecret();
  } catch {
    return NextResponse.json({ error: { code: 'SERVER_ERROR', message: 'LiveKit not configured' } }, { status: 500 });
  }

  const roomName = `voice-${channelId}`;

  const at = new AccessToken(apiKey, apiSecret, {
    identity: session.user.id,
    name: session.user.name ?? undefined,
    ttl: '4h',
  });

  at.addGrant({
    room: roomName,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    canUpdateOwnMetadata: true,
    // 화면 공유는 모든 참가자 허용 (정책)
    canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
  });

  const token = await at.toJwt();

  return NextResponse.json({
    data: {
      token,
      roomName,
      livekitUrl: env.livekit.publicUrl ?? (env.isProduction ? '' : 'ws://localhost:7880'),
      channelName: channel.name,
    },
  });
});
