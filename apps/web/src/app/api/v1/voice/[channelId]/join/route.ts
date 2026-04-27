import { NextResponse } from 'next/server';
import { AccessToken, TrackSource } from 'livekit-server-sdk';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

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

  if (channel.isPrivate && enrollment.role !== 'INSTRUCTOR' && session.user.role !== 'ADMIN') {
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

  // LiveKit 토큰 생성
  const apiKey = process.env['LIVEKIT_API_KEY'];
  const apiSecret = process.env['LIVEKIT_API_SECRET'];

  if (!apiKey || !apiSecret) {
    return NextResponse.json({ error: { code: 'SERVER_ERROR', message: 'LiveKit not configured' } }, { status: 500 });
  }

  const roomName = `voice-${channelId}`;

  const at = new AccessToken(apiKey, apiSecret, {
    identity: session.user.id,
    name: session.user.name ?? undefined,
    ttl: '4h',
  });

  // 화면 공유는 강사·관리자만 (video 라우트와 동일 정책)
  const isInstructor = enrollment.role === 'INSTRUCTOR' || enrollment.role === 'TA';
  const isAdmin = session.user.role === 'ADMIN';
  const canShareScreen = isInstructor || isAdmin;

  at.addGrant({
    room: roomName,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    canUpdateOwnMetadata: true,
    canPublishSources: canShareScreen
      ? [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO]
      : [TrackSource.CAMERA, TrackSource.MICROPHONE],
  });

  const token = await at.toJwt();

  return NextResponse.json({
    data: {
      token,
      roomName,
      livekitUrl: process.env['NEXT_PUBLIC_LIVEKIT_URL'] ?? (process.env['NODE_ENV'] === 'production' ? '' : 'ws://localhost:7880'),
      channelName: channel.name,
    },
  });
});
