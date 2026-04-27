import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { EgressClient, EncodedFileOutput, EncodedFileType, S3Upload } from 'livekit-server-sdk';

const apiKey = process.env['LIVEKIT_API_KEY'] ?? '';
const apiSecret = process.env['LIVEKIT_API_SECRET'] ?? '';
const livekitHost = process.env['LIVEKIT_HOST'] ?? 'http://livekit:7880';

// OCI S3 호환 설정
const ociNamespace = process.env['OCI_STORAGE_NAMESPACE'] ?? '';
const ociBucket = process.env['OCI_STORAGE_BUCKET'] ?? 'campfire-uploads';
const ociRegion = process.env['OCI_STORAGE_REGION'] ?? 'ap-seoul-1';
const ociAccessKey = process.env['OCI_STORAGE_ACCESS_KEY'] ?? '';
const ociSecretKey = process.env['OCI_STORAGE_SECRET_KEY'] ?? '';

function createS3Output(classId: string): EncodedFileOutput {
  const s3 = new S3Upload({
    accessKey: ociAccessKey,
    secret: ociSecretKey,
    region: ociRegion,
    endpoint: `https://${ociNamespace}.compat.objectstorage.${ociRegion}.oraclecloud.com`,
    bucket: ociBucket,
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

  if (!apiKey || !apiSecret) {
    return NextResponse.json({ error: { code: 'SERVER_ERROR', message: 'LiveKit not configured' } }, { status: 500 });
  }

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
