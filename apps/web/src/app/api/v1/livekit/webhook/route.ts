/**
 * LiveKit webhook 수신 — 운영 이벤트를 AuditLog에 기록.
 *
 * livekit.yml에 webhook URL이 등록되어 있고, 모든 요청은 LIVEKIT_API_KEY로 서명된 JWT
 * Authorization 헤더를 포함한다. WebhookReceiver가 이를 검증.
 *
 * 주의: withErrorHandler를 사용하지 않는다 — 그 래퍼는 same-origin CSRF 검증을 강제하는데,
 * LiveKit 컨테이너에서 오는 webhook은 same-origin이 아니므로 차단된다.
 * WebhookReceiver의 JWT 검증이 이를 대체.
 *
 * AuditLog action 타입:
 *   VIDEO_JOIN          — participant_joined
 *   VIDEO_LEAVE         — participant_left
 *   VIDEO_TRACK_PUBLISH — track_published
 *   VIDEO_TRACK_UNPUBLISH — track_unpublished
 *   VIDEO_ROOM_STARTED  — room_started
 *   VIDEO_ROOM_FINISHED — room_finished
 *   VIDEO_EGRESS_STARTED / VIDEO_EGRESS_ENDED — 녹화 시작/종료
 *   VIDEO_EGRESS_UPDATED — 녹화 status 전이 (status 변경 시점만)
 *
 * userId는 LiveKit identity = session.user.id (token 라우트에서 그렇게 설정).
 */
import { NextRequest, NextResponse } from 'next/server';
import { WebhookReceiver, type WebhookEvent } from 'livekit-server-sdk';
import { logAudit } from '@/lib/audit';
import { env } from '@/lib/env';

// 모듈 lazy init — 미설정 환경(테스트·도커 미배포)에서 import 시 throw 방지.
let cachedReceiver: WebhookReceiver | null = null;
function getReceiver(): WebhookReceiver {
  if (!cachedReceiver) {
    cachedReceiver = new WebhookReceiver(env.livekit.apiKey(), env.livekit.apiSecret());
  }
  return cachedReceiver;
}

// egress_updated는 같은 status로 여러 번 emit 될 수 있음 — status 전이만 audit.
// 메모리 Map (singleton — Next.js dev 핫리로드 시 reset 가능). 운영에선 redis 권장이나
// egress 동시 진행 1~수개 수준이면 충분.
const lastEgressStatus = new Map<string, string>();

export async function POST(req: NextRequest): Promise<NextResponse> {
  let event: WebhookEvent;
  try {
    const body = await req.text();
    const auth = req.headers.get('authorization') ?? '';
    event = await getReceiver().receive(body, auth);
  } catch (err) {
    console.warn('[livekit-webhook] verify failed', err);
    return NextResponse.json(
      { error: { code: 'UNAUTHORIZED', message: 'invalid webhook signature' } },
      { status: 401 },
    );
  }

  const action = mapAction(event.event);
  if (!action) {
    return NextResponse.json({ data: { ignored: event.event } });
  }

  // egress_updated: status 전이 시점만 audit (같은 status 반복 drop)
  if (event.event === 'egress_updated') {
    const egressId = event.egressInfo?.egressId;
    const status = event.egressInfo?.status?.toString();
    if (!egressId || !status) {
      return NextResponse.json({ data: { ignored: 'egress_updated without id/status' } });
    }
    if (lastEgressStatus.get(egressId) === status) {
      return NextResponse.json({ data: { ignored: 'egress_updated same status' } });
    }
    lastEgressStatus.set(egressId, status);
    // egress 종료 시점에 cleanup
    if (status === 'EGRESS_COMPLETE' || status === 'EGRESS_FAILED' || status === 'EGRESS_ABORTED') {
      // 다음 audit 후 size 관리 — 즉시 삭제하지 않음 (재emit 가능)
      setTimeout(() => lastEgressStatus.delete(egressId), 60_000);
    }
  }

  try {
    await logAudit({
      userId: event.participant?.identity,
      action,
      target: event.room?.name ?? event.egressInfo?.roomName,
      details: {
        event: event.event,
        roomSid: event.room?.sid,
        participantName: event.participant?.name,
        participantSid: event.participant?.sid,
        // 트랙 풍부화 — 코덱·해상도·simulcast로 품질 분석 가능
        trackSource: event.track?.source,
        trackType: event.track?.type,
        trackSid: event.track?.sid,
        trackMimeType: event.track?.mimeType,
        trackWidth: event.track?.width,
        trackHeight: event.track?.height,
        trackSimulcast: event.track?.simulcast,
        // egress 풍부화 — 종료 후 파일·duration·error 분석
        egressId: event.egressInfo?.egressId,
        egressStatus: event.egressInfo?.status,
        egressStartedAt: event.egressInfo?.startedAt?.toString(),
        egressEndedAt: event.egressInfo?.endedAt?.toString(),
        egressError: event.egressInfo?.error,
        numParticipants: event.room?.numParticipants,
      },
    });
  } catch (err) {
    console.error('[livekit-webhook] audit log failed', err);
  }

  return NextResponse.json({ data: { ok: true } });
}

function mapAction(event: string): string | null {
  switch (event) {
    case 'participant_joined':    return 'VIDEO_JOIN';
    case 'participant_left':      return 'VIDEO_LEAVE';
    case 'track_published':       return 'VIDEO_TRACK_PUBLISH';
    case 'track_unpublished':     return 'VIDEO_TRACK_UNPUBLISH';
    case 'room_started':          return 'VIDEO_ROOM_STARTED';
    case 'room_finished':         return 'VIDEO_ROOM_FINISHED';
    case 'egress_started':        return 'VIDEO_EGRESS_STARTED';
    case 'egress_ended':          return 'VIDEO_EGRESS_ENDED';
    case 'egress_updated':        return 'VIDEO_EGRESS_UPDATED';
    default:                      return null;  // ingress_*, etc.
  }
}
