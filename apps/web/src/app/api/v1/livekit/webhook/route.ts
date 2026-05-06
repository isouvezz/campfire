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
        trackSource: event.track?.source,
        trackType: event.track?.type,
        trackSid: event.track?.sid,
        egressId: event.egressInfo?.egressId,
        egressStatus: event.egressInfo?.status,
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
    default:                      return null;  // egress_updated, ingress_*, etc.
  }
}
