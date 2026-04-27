import { NextResponse } from 'next/server';
import { AccessToken, TrackSource } from 'livekit-server-sdk';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = (await req.json()) as { classId?: string; breakoutRoomId?: string };
  if (!body.classId || !body.breakoutRoomId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId and breakoutRoomId required' } }, { status: 400 });
  }

  // enrollment 확인
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: body.classId } },
  });

  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled' } }, { status: 403 });
  }

  const apiKey = process.env['LIVEKIT_API_KEY'];
  const apiSecret = process.env['LIVEKIT_API_SECRET'];

  if (!apiKey || !apiSecret) {
    return NextResponse.json({ error: { code: 'SERVER_ERROR', message: 'LiveKit not configured' } }, { status: 500 });
  }

  const roomName = `breakout-${body.breakoutRoomId}`;

  const at = new AccessToken(apiKey, apiSecret, {
    identity: session.user.id,
    name: session.user.name ?? undefined,
    ttl: '2h',
  });

  at.addGrant({
    room: roomName,
    roomJoin: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    canUpdateOwnMetadata: true,
    canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
  });

  const token = await at.toJwt();

  return NextResponse.json({
    data: {
      token,
      roomName,
      livekitUrl: process.env['NEXT_PUBLIC_LIVEKIT_URL'] ?? (process.env['NODE_ENV'] === 'production' ? '' : 'ws://localhost:7880'),
    },
  });
});
