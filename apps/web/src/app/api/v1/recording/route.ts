import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { EgressClient } from 'livekit-server-sdk';
import { env } from '@/lib/env';
import { logAudit } from '@/lib/audit';
import { RecordingStatus } from '@prisma/client';

/**
 * 녹화 응급 정지 — admin 전용.
 *
 * spec 2026-05-06-auto-recording 정책: 강사 수동 시작/정지 불허, POST 엔드포인트 제거.
 * 진행 중인 자동 녹화를 admin이 응급 정지해야 할 때만 사용 (DB row의 status를 ABORTED로
 * 미리 marker 남기고, LiveKit egress stop 호출. 이후 egress_ended webhook이 와도
 * webhook 핸들러가 ABORTED 상태를 보존).
 */
export const DELETE = withErrorHandler(async (req: Request) => {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: { code: 'UNAUTHORIZED', message: 'Not authenticated' } }, { status: 401 });
  }

  if (session.user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: { code: 'FORBIDDEN', message: '응급 정지는 관리자만 가능합니다' } },
      { status: 403 },
    );
  }

  const body = (await req.json()) as { egressId?: string };
  if (!body.egressId) {
    return NextResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'egressId required' } }, { status: 400 });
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

  // ABORTED marker 먼저 — webhook이 곧 도착해 status를 덮어쓰지 않도록.
  // updatemany는 row 없을 때 0건 update로 무사 통과 (webhook이 아직 row 못 만든 race도 OK).
  await prisma.recording.updateMany({
    where: { egressId: body.egressId },
    data: { status: RecordingStatus.ABORTED, triggeredBy: 'ADMIN_EMERGENCY' },
  });

  try {
    const egressClient = new EgressClient(livekitHost, apiKey, apiSecret);
    await egressClient.stopEgress(body.egressId);
  } catch (err) {
    console.error('[recording:emergency-stop]', err);
    return NextResponse.json({
      error: { code: 'RECORDING_ERROR', message: 'Failed to stop recording' },
    }, { status: 500 });
  }

  await logAudit({
    userId: session.user.id,
    action: 'RECORDING_EMERGENCY_STOP',
    target: body.egressId,
  });

  return NextResponse.json({ data: { status: 'aborted' } });
});
