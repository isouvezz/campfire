import { EgressClient, RoomServiceClient } from 'livekit-server-sdk';
import { env } from './env';

/**
 * LiveKit 서버 HTTP 호스트 — RoomServiceClient/EgressClient용.
 * 우선순위: LIVEKIT_HOST(env.livekit.host) → NEXT_PUBLIC_LIVEKIT_URL의 ws:/wss: → http:/https: 변환.
 * env.livekit.host의 default 'http://livekit:7880'이 docker-compose 기본을 cover.
 */
function resolveHost(): string {
  if (env.livekit.host) return env.livekit.host;
  if (env.livekit.publicUrl) {
    return env.livekit.publicUrl.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:');
  }
  return 'http://livekit:7880';
}

export function getRoomServiceClient(): RoomServiceClient {
  return new RoomServiceClient(resolveHost(), env.livekit.apiKey(), env.livekit.apiSecret());
}

export function getEgressClient(): EgressClient {
  return new EgressClient(resolveHost(), env.livekit.apiKey(), env.livekit.apiSecret());
}
