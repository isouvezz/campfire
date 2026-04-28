/**
 * Admin → Socket.io 클라이언트 외부 emitter.
 *
 * api 서비스가 @socket.io/redis-adapter로 redis를 백엔드 삼아 동작하므로,
 * admin 같은 외부 프로세스도 같은 redis로 socket.io 이벤트를 발행할 수 있다.
 *
 * 사용:
 *   const emitter = await getEmitter();
 *   emitter.to(`channel:${channelId}`).emit('chat:message:received', payload);
 *
 * 주의: 이 emitter는 한 번 생성하면 프로세스 lifetime 동안 재사용 (모듈 캐시).
 */

import { Emitter } from '@socket.io/redis-emitter';
import { createClient } from 'redis';

let cached: Promise<Emitter> | null = null;

async function createEmitter(): Promise<Emitter> {
  const url = process.env['REDIS_URL'] ?? 'redis://redis:6379';
  const client = createClient({ url });
  client.on('error', (err: Error) => console.error('[admin:redis-emitter]', err.message));
  await client.connect();
  // 공식 example과 동일 패턴 — Emitter는 publish만 사용하므로 redis v4 client로 충분
  return new Emitter(client as unknown as ConstructorParameters<typeof Emitter>[0]);
}

export async function getEmitter(): Promise<Emitter> {
  cached ??= createEmitter();
  return cached;
}
