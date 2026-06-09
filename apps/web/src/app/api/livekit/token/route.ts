import { NextRequest, NextResponse } from 'next/server';
import { AccessToken, TrackSource, RoomServiceClient } from 'livekit-server-sdk';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { isRecordingEnabled } from '@/lib/system-settings';
import { buildViewerIdentity } from '@/lib/livekit-identity';
import { isLectureModerator } from '@campfire/shared';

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

  const body = (await req.json()) as { classId?: string; mode?: RequestedMode; deviceId?: string };
  const classId = body.classId;
  const requestedMode: RequestedMode = body.mode ?? 'auto';
  const deviceId = typeof body.deviceId === 'string' && body.deviceId.length > 0 ? body.deviceId : null;

  if (!classId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId is required' } }, { status: 400 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId } },
  });

  // 글로벌 ADMIN은 미등록이어도 입장 허용(형제 라우트와 일관).
  const isAdmin = session.user.role === 'ADMIN';
  if (!enrollment && !isAdmin) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Not enrolled in this class' } }, { status: 403 });
  }

  // 강의가 닫혀 있으면 모더레이터(또는 글로벌 ADMIN)만 입장 가능(여는 주체). 그 외 403.
  const cls = await prisma.class.findUnique({
    where: { id: classId },
    select: { lectureOpen: true, lectureAiEnabled: true },
  });
  if (!cls?.lectureOpen && !isAdmin && !(enrollment && isLectureModerator(enrollment.role))) {
    return NextResponse.json({ error: { code: 'LECTURE_CLOSED', message: '강의가 아직 시작되지 않았습니다' } }, { status: 403 });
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

  // mode 결정 (spec: docs/superpowers/specs/2026-05-21-multi-device-viewer.md):
  // - 'viewer' 명시 → viewer 발급.
  // - 'publisher' 명시 → publisher 발급 (takeover).
  // - 'auto' → LiveKit 본인 publisher 활성 + metadata.deviceId 비교:
  //     같은 deviceId(자기 reconnect) → publisher, 다른 deviceId(다른 device) → viewer.
  //     deviceId 없거나 비교 실패 시 publisher fallback (자기 disconnect 안전).
  let resolvedMode: 'publisher' | 'viewer' = requestedMode === 'viewer' ? 'viewer' : 'publisher';
  if (requestedMode === 'auto' && deviceId) {
    try {
      const rs = new RoomServiceClient(livekitHost, apiKey, apiSecret);
      const participants = await rs.listParticipants(roomName);
      const selfPublisher = participants.find((p) => p.identity === session.user.id);
      if (selfPublisher) {
        const parsed = parsePublisherMetadata(selfPublisher.metadata);
        const isSelfDevice = parsed?.deviceId === deviceId;
        if (!isSelfDevice) resolvedMode = 'viewer';
      }
    } catch {
      /* listParticipants 실패 시 publisher fallback */
    }
  }

  const identity = resolvedMode === 'viewer' ? buildViewerIdentity(session.user.id) : session.user.id;

  // 표시이름은 입장 시점에 DB 최신값을 직접 조회한다 — session.user.name(JWT)은 5분 TTL이라
  // 이름 변경 직후엔 옛 이름이 박혀 강의실(타일·참가자목록)에 stale 노출됨(TASK-6203). identity는
  // 불변(출석·캡쳐·presence는 identity 기준)이라 표시이름만 최신화한다. 라운지 토큰과 동일 패턴.
  const me = await prisma.user.findUnique({ where: { id: session.user.id }, select: { name: true } });

  const at = new AccessToken(apiKey, apiSecret, {
    identity,
    name: me?.name ?? session.user.name ?? undefined,
    ttl: '4h',
    // participant.metadata로 LiveKit에 노출 — 자동 모드 결정 시 deviceId 식별용.
    metadata: deviceId ? JSON.stringify({ deviceId }) : undefined,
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
      aiSummaryEnabled: cls?.lectureAiEnabled ?? true,
    },
  });
}

function parsePublisherMetadata(metadata: string | undefined): { deviceId?: string } | null {
  if (!metadata) return null;
  try {
    const obj = JSON.parse(metadata) as { deviceId?: string };
    if (typeof obj?.deviceId === 'string') return obj;
    return null;
  } catch {
    return null;
  }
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
