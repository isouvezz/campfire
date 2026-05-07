import { NextRequest, NextResponse } from 'next/server';
import { AccessToken, TrackSource, RoomServiceClient, EncodedFileOutput, EncodedFileType, S3Upload, RoomCompositeEgressRequest, RoomEgress } from 'livekit-server-sdk';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { env } from '@/lib/env';
import { isRecordingEnabled } from '@/lib/system-settings';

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
    canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO],
  });

  const token = await at.toJwt();
  // recording.enabled 시스템 설정을 같이 노출 — 클라이언트에서 강사 UI 노출 분기.
  // 추가 fetch 없이 token 발급과 동시에 결정 가능.
  const recordingEnabled = await isRecordingEnabled();

  return NextResponse.json({
    data: {
      token,
      roomName,
      livekitUrl: env.livekit.publicUrl ?? (env.isProduction ? '' : 'ws://localhost:7880'),
      recordingEnabled,
    },
  });
}

async function ensureRecordingRoom(
  livekitHost: string,
  apiKey: string,
  apiSecret: string,
  roomName: string,
  classId: string,
): Promise<void> {
  const rs = new RoomServiceClient(livekitHost, apiKey, apiSecret);

  // 항상 createRoom 시도. AlreadyExists는 무시.
  // - listRooms로 미리 skip하던 이전 로직은 LiveKit auto-create가 클라이언트 connect 직전에
  //   만들어 둔 룸을 보고 skip → 정작 우리가 원하는 egress 옵션이 등록 안 됨 회귀 발생.
  // - createRoom의 멱등성: LiveKit는 같은 이름 룸이 이미 있으면 AlreadyExists. 옵션은 첫 호출에만
  //   적용되므로, opts 없이 자동 생성된 룸은 한 번 empty_timeout으로 정리된 후 다음 token에서
  //   본 호출이 진짜 옵션과 함께 룸을 만든다. empty_timeout 30초라 회복 빠름.
  const fileOutputs: EncodedFileOutput[] = [];
  if (env.oci.namespace && env.oci.accessKey && env.oci.secretKey) {
    const s3 = new S3Upload({
      accessKey: env.oci.accessKey,
      secret: env.oci.secretKey,
      region: env.oci.region,
      endpoint: `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`,
      bucket: env.oci.bucket,
      forcePathStyle: true,
    });
    fileOutputs.push(new EncodedFileOutput({
      fileType: EncodedFileType.MP4,
      filepath: `recordings/${classId}/{room_name}-{time}.mp4`,
      output: { case: 's3', value: s3 },
    }));
  }

  const createOpts: { name: string; egress?: RoomEgress } = { name: roomName };
  if (fileOutputs.length > 0) {
    createOpts.egress = new RoomEgress({
      room: new RoomCompositeEgressRequest({
        roomName, // proto required
        layout: 'grid',
        fileOutputs,
      }),
    });
  }

  console.log('[livekit/token] createRoom call', { roomName, hasEgress: fileOutputs.length > 0 });
  try {
    await rs.createRoom(createOpts);
    console.log('[livekit/token] createRoom OK', { roomName, hasEgress: fileOutputs.length > 0 });
  } catch (err) {
    const msg = String(err instanceof Error ? err.message : err);
    if (msg.includes('AlreadyExists') || msg.includes('already exists')) {
      console.log('[livekit/token] createRoom AlreadyExists — skip', { roomName });
      return;
    }
    throw err;
  }
}
