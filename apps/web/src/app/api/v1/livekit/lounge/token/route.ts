import { NextRequest, NextResponse } from 'next/server';
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';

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
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });
  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }
  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, loungeCharacter: true, loungeColorHue: true },
  });
  if (!user) {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'User missing' } }, { status: 404 });
  }
  let apiKey: string;
  let apiSecret: string;
  try {
    apiKey = env.livekit.apiKey();
    apiSecret = env.livekit.apiSecret();
  } catch {
    return NextResponse.json({ error: { code: 'SERVER_ERROR', message: 'LiveKit not configured' } }, { status: 500 });
  }
  const roomName = `class-${classId}-lounge`;
  const livekitHost = env.livekit.host ?? 'http://livekit:7880';

  // empty_timeout=30 — spec §10 (idempotent; AlreadyExists OK)
  try {
    const rs = new RoomServiceClient(livekitHost, apiKey, apiSecret);
    await rs.createRoom({ name: roomName, emptyTimeout: 30 });
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err);
    if (!msg.includes('AlreadyExists') && !msg.includes('already exists')) {
      // non-fatal: token still works with auto-created room
      console.error('[lounge/token] createRoom failed', err);
    }
  }

  // 100-participant cap — spec §10
  try {
    const rs = new RoomServiceClient(livekitHost, apiKey, apiSecret);
    const participants = await rs.listParticipants(roomName);
    if (participants.length >= 100) {
      return NextResponse.json({ error: { code: 'CAPACITY_FULL', message: '라운지 정원(100명) 초과 — 잠시 후 재시도' } }, { status: 503 });
    }
  } catch {
    // room doesn't exist yet — count=0, allow join
  }

  const loungeRole = (session.user as { id: string; role?: string }).role === 'ADMIN'
    ? 'admin'
    : enrollment.role.toLowerCase();
  const at = new AccessToken(apiKey, apiSecret, {
    identity: user.id,
    name: user.name ?? undefined,
    metadata: JSON.stringify({ loungeRole, loungeCharacter: user.loungeCharacter, loungeColorHue: user.loungeColorHue }),
  });
  at.addGrant({ roomJoin: true, room: roomName, canPublish: true, canPublishData: true, canSubscribe: true, canUpdateOwnMetadata: true });
  const token = await at.toJwt();
  return NextResponse.json({ data: { token, roomName, serverUrl: env.livekit.publicUrl ?? (env.isProduction ? '' : 'ws://localhost:7880'), loungeCharacter: user.loungeCharacter ?? 'doux', loungeColorHue: user.loungeColorHue ?? 0 } });
}
