import { NextRequest, NextResponse } from 'next/server';
import { AccessToken, TrackSource } from 'livekit-server-sdk';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = (await req.json()) as { classId?: string };
  const classId = body.classId;

  if (!classId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId is required' } }, { status: 400 });
  }

  // enrollment 확인
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });

  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }

  const apiKey = process.env['LIVEKIT_API_KEY'];
  const apiSecret = process.env['LIVEKIT_API_SECRET'];

  if (!apiKey || !apiSecret) {
    return NextResponse.json({ error: { code: 'SERVER_ERROR', message: 'LiveKit not configured' } }, { status: 500 });
  }

  const roomName = `class-${classId}`;
  // 화면 공유 권한 — 강사·TA·관리자
  const isInstructor = enrollment.role === 'INSTRUCTOR' || enrollment.role === 'TA';
  const isAdmin = session.user.role === 'ADMIN';
  const canShareScreen = isInstructor || isAdmin;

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
    // 손 들기 등 본인 attributes 갱신용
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
    },
  });
}
