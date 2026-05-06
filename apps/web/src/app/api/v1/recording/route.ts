import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { EgressClient, EncodedFileOutput, EncodedFileType, S3Upload } from 'livekit-server-sdk';
import { env } from '@/lib/env';
import { isRecordingEnabled } from '@/lib/system-settings';

// recording은 OCI 기본 region 'ap-seoul-1'을 쓰지만 env.oci.region default는 'ap-chuncheon-1'.
// 운영 .env에 OCI_STORAGE_REGION 명시되어 있으므로 default 의존 없음.
function createS3Output(classId: string): EncodedFileOutput {
  const s3 = new S3Upload({
    accessKey: env.oci.accessKey,
    secret: env.oci.secretKey,
    region: env.oci.region,
    endpoint: `https://${env.oci.namespace}.compat.objectstorage.${env.oci.region}.oraclecloud.com`,
    bucket: env.oci.bucket,
    forcePathStyle: true,
  });

  return new EncodedFileOutput({
    fileType: EncodedFileType.MP4,
    filepath: `recordings/${classId}/{room_name}-{time}.mp4`,
    output: { case: 's3', value: s3 },
  });
}

// 녹화 시작
export const POST = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = (await req.json()) as { classId?: string; roomName?: string; layout?: string };
  if (!body.classId || !body.roomName) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'classId and roomName required' } }, { status: 400 });
  }

  const allowedLayouts = ['grid', 'speaker', 'single-speaker'];
  const layout = body.layout && allowedLayouts.includes(body.layout) ? body.layout : 'speaker';

  // 강사/어드민만 녹화 가능
  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: body.classId } },
  });

  if (!enrollment || (enrollment.role !== 'INSTRUCTOR' && session.user.role !== 'ADMIN')) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only instructors can record' } }, { status: 403 });
  }

  const recordingEnabled = await isRecordingEnabled();
  if (!recordingEnabled) {
    return NextResponse.json(
      { error: { code: 'RECORDING_DISABLED', message: '녹화 기능이 비활성화되었습니다' } },
      { status: 403 },
    );
  }

  let apiKey: string;
  let apiSecret: string;
  try {
    apiKey = env.livekit.apiKey();
    apiSecret = env.livekit.apiSecret();
  } catch {
    return NextResponse.json({ error: { code: 'SERVER_ERROR', message: 'LiveKit not configured' } }, { status: 500 });
  }
  const livekitHost = env.livekit.host ?? 'http://livekit:7880';

  try {
    const egressClient = new EgressClient(livekitHost, apiKey, apiSecret);
    const output = createS3Output(body.classId);
    const info = await egressClient.startRoomCompositeEgress(
      body.roomName,
      { file: output },
      { layout },
    );

    // 감사 로그
    const { logAudit } = await import('@/lib/audit');
    await logAudit({
      userId: session.user.id,
      action: 'RECORDING_START',
      target: body.roomName,
      details: { egressId: info.egressId, layout },
    });

    return NextResponse.json({
      data: {
        egressId: info.egressId,
        status: 'recording',
      },
    });
  } catch (err) {
    console.error('[recording:start]', err);
    return NextResponse.json({
      error: { code: 'RECORDING_ERROR', message: 'Failed to start recording. Check LiveKit Egress service.' },
    }, { status: 500 });
  }
});

// 녹화 중지
export const DELETE = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  const body = (await req.json()) as { egressId?: string; classId?: string };
  if (!body.egressId || !body.classId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'egressId and classId required' } }, { status: 400 });
  }

  const enrollment = await prisma.enrollment.findUnique({
    where: { userId_classId: { userId: session.user.id, classId: body.classId } },
  });

  if (!enrollment || (enrollment.role !== 'INSTRUCTOR' && session.user.role !== 'ADMIN')) {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Only instructors can stop recording' } }, { status: 403 });
  }

  let apiKey: string;
  let apiSecret: string;
  try {
    apiKey = env.livekit.apiKey();
    apiSecret = env.livekit.apiSecret();
  } catch {
    return NextResponse.json({ error: { code: 'SERVER_ERROR', message: 'LiveKit not configured' } }, { status: 500 });
  }
  const livekitHost = env.livekit.host ?? 'http://livekit:7880';

  try {
    const egressClient = new EgressClient(livekitHost, apiKey, apiSecret);
    await egressClient.stopEgress(body.egressId);

    const { logAudit } = await import('@/lib/audit');
    await logAudit({
      userId: session.user.id,
      action: 'RECORDING_STOP',
      target: body.egressId,
    });

    return NextResponse.json({ data: { status: 'stopped' } });
  } catch (err) {
    console.error('[recording:stop]', err);
    return NextResponse.json({
      error: { code: 'RECORDING_ERROR', message: 'Failed to stop recording' },
    }, { status: 500 });
  }
});
