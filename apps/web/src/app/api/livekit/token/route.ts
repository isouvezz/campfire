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

  return NextResponse.json({
    data: {
      token,
      roomName,
      livekitUrl: env.livekit.publicUrl ?? (env.isProduction ? '' : 'ws://localhost:7880'),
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

  // 이미 룸이 존재하면 skip. egress 옵션은 변경 불가하지만 첫 createRoom이 성공한 룸이라면
  // 옵션이 이미 셋된 상태이므로 추가 작업 불요. 룸이 비어 empty_timeout으로 정리되면 다음
  // token 요청 시 새로 만들면서 옵션 재설정.
  const existing = await rs.listRooms([roomName]).catch(() => []);
  if (existing.length > 0) return;

  if (!env.oci.namespace || !env.oci.accessKey || !env.oci.secretKey) {
    // OCI 미설정 — egress 옵션 없이 룸만 생성. 강의는 정상 진행, 녹화 안 됨.
    await rs.createRoom({ name: roomName }).catch(() => {/* race AlreadyExists 무시 */});
    return;
  }

  const s3 = new S3Upload({
    accessKey: env.oci.accessKey,
    secret: env.oci.secretKey,
    region: env.oci.region,
    endpoint: `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`,
    bucket: env.oci.bucket,
    forcePathStyle: true,
  });

  const fileOutput = new EncodedFileOutput({
    fileType: EncodedFileType.MP4,
    filepath: `recordings/${classId}/{room_name}-{time}.mp4`,
    output: { case: 's3', value: s3 },
  });

  const roomComposite = new RoomCompositeEgressRequest({
    roomName, // proto required, RoomEgress가 활성화되면 LiveKit이 어차피 룸 이름으로 채움
    layout: 'grid',
    fileOutputs: [fileOutput],
  });

  const egress = new RoomEgress({ room: roomComposite });

  await rs.createRoom({
    name: roomName,
    // 첫 publisher join 시 자동으로 egress 시작. 마지막 leave + empty_timeout 후 자동 종료.
    egress,
  }).catch((err) => {
    const msg = String(err?.message ?? err ?? '');
    if (!msg.includes('AlreadyExists') && !msg.includes('already exists')) {
      throw err;
    }
  });
}
