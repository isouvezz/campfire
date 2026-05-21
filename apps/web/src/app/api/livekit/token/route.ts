import { NextRequest, NextResponse } from 'next/server';
import { AccessToken, TrackSource, RoomServiceClient } from 'livekit-server-sdk';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { isRecordingEnabled } from '@/lib/system-settings';
import { buildViewerIdentity } from '@/lib/livekit-identity';

type RequestedMode = 'auto' | 'publisher' | 'viewer';

/**
 * 화상 강의 LiveKit 토큰 발급 + 자동 녹화 룸 setup.
 *
 * roomName 'class-{classId}' 룸은 항상 자동 녹화 (recording.enabled = false면 미설정).
 * VOICE 채널·DM은 본 라우트를 거치지 않거나 다른 roomName을 가지므로 자동 녹화 영향 없음.
 *
 * createRoom은 idempotent — 이미 있는 룸이면 listRooms로 미리 detect해 skip하고,
 * race로 동시 호출된 경우 LiveKit이 던지는 AlreadyExists는 catch해서 무시.
 *
 * spec: docs/superpowers/specs/2026-05-06-auto-recording.md
 */
export async function POST(req: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = (await req.json()) as { classId?: string; mode?: RequestedMode };
  const classId = body.classId;
  const requestedMode: RequestedMode = body.mode ?? 'auto';

  if (!classId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId is required' } }, { status: 400 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });

  if (!enrollment) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }

  let apiKey: string;
  let apiSecret: string;
  try {
    apiKey = env.livekit.apiKey();
    apiSecret = env.livekit.apiSecret();
  } catch {
    return NextResponse.json({ error: { code: 'SERVER_ERROR', message: 'LiveKit not configured' } }, { status: 500 });
  }

  const roomName = `class-${classId}`;
  const livekitHost = env.livekit.host ?? 'http://livekit:7880';

  if (await isRecordingEnabled()) {
    try {
      await ensureRecordingRoom(livekitHost, apiKey, apiSecret, roomName, classId);
    } catch (err) {
      // createRoom 실패는 강의 자체에 치명적이지 않음 — 녹화만 누락. 로그 후 진행.
      console.error('[livekit/token] ensureRecordingRoom failed', err);
    }
  }

  // mode 결정.
  // 'viewer' 명시 → viewer 발급.
  // 'auto' | 'publisher' → publisher 발급 (takeover. LiveKit이 기존 동일 identity disconnect).
  //
  // 이전 'auto'에서 본인 publisher 활성 시 자동 viewer로 변경하던 로직은 자기 자신의
  // 잔재 publisher를 다른 device로 오인해 모바일이 viewer로 발급되어 cam 사용 불가
  // (튕김) 회귀가 발생. device 식별 메커니즘(localStorage deviceId + AccessToken metadata)
  // 도입 시 자동 viewer 결정 재활성 예정.
  const resolvedMode: 'publisher' | 'viewer' = requestedMode === 'viewer' ? 'viewer' : 'publisher';

  const identity = resolvedMode === 'viewer' ? buildViewerIdentity(session.user.id) : session.user.id;

  const at = new AccessToken(apiKey, apiSecret, {
    identity,
    name: session.user.name ?? undefined,
    ttl: '4h',
  });

  at.addGrant({
    room: roomName,
    roomJoin: true,
    canPublish: resolvedMode === 'publisher',
    canSubscribe: true,
    canPublishData: true,
    canUpdateOwnMetadata: true,
    canPublishSources: resolvedMode === 'publisher'
      ? [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO]
      : [],
  });

  const token = await at.toJwt();
  const recordingEnabled = await isRecordingEnabled();

  return NextResponse.json({
    data: {
      token,
      roomName,
      livekitUrl: env.livekit.publicUrl ?? (env.isProduction ? '' : 'ws://localhost:7880'),
      recordingEnabled,
      mode: resolvedMode,
    },
  });
}

async function ensureRecordingRoom(
  livekitHost: string,
  apiKey: string,
  apiSecret: string,
  roomName: string,
  // classId parameter는 보존 — 추후 room option 확장 시 사용
  _classId: string,
): Promise<void> {
  // 변경: 이전엔 createRoom 시 RoomCompositeEgressRequest를 옵션으로 등록해 LiveKit이
  // room 생성 시점에 자동으로 egress 시작. 그러나 publisher 없는 상태에서 시작되면
  // "Start signal not received"로 실패 빈번 → webhook의 track_published(Camera)에서
  // 수동 시작으로 변경 (apps/web/src/lib/recording-egress.ts).
  // createRoom 자체는 멱등성 보장 + 명시적 room 보장 위해 유지.
  const rs = new RoomServiceClient(livekitHost, apiKey, apiSecret);
  try {
    await rs.createRoom({ name: roomName });
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err);
    if (msg.includes('AlreadyExists') || msg.includes('already exists')) return;
    throw err;
  }
}
