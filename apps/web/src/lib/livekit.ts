import { EgressClient, RoomServiceClient } from 'livekit-server-sdk';

const apiKey = process.env['LIVEKIT_API_KEY'] ?? '';
const apiSecret = process.env['LIVEKIT_API_SECRET'] ?? '';

/**
 * LiveKit 서버 HTTP 호스트 — RoomServiceClient/EgressClient용.
 * 우선순위: LIVEKIT_HOST → NEXT_PUBLIC_LIVEKIT_URL의 ws:/wss: → http:/https: 변환 → 'http://livekit:7880' (docker-compose 기본).
 * 이 fallback 덕분에 자체 호스팅 dev에서도 별도 환경 변수 없이 동작한다.
 */
const livekitHost = process.env['LIVEKIT_HOST']
  ?? process.env['NEXT_PUBLIC_LIVEKIT_URL']?.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:')
  ?? 'http://livekit:7880';

export function getRoomServiceClient(): RoomServiceClient {
  return new RoomServiceClient(livekitHost, apiKey, apiSecret);
}

export function getEgressClient(): EgressClient {
  return new EgressClient(livekitHost, apiKey, apiSecret);
}
