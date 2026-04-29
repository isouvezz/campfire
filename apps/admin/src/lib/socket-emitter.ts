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
 * 캐시 정책: 한 번 연결한 client를 모듈 캐시로 재사용. redis 연결이 끊기거나
 * 초기 연결이 실패하면 cache를 비워서 다음 getEmitter()가 자동 재연결.
 */

import { Emitter } from '@socket.io/redis-emitter';
import { createClient } from 'redis';

let cached: Promise<Emitter> | null = null;

async function createEmitter(): Promise<Emitter> {
  const url = process.env['REDIS_URL'] ?? 'redis://redis:6379';
  const client = createClient({ url });
  // 연결 후 끊기거나 에러 발생 시 cache 무효화 → 다음 publish가 새 연결로 재시도.
  // (이게 없으면 redis 재시작 후 영영 broken Emitter를 들고 있게 됨)
  function resetCache(): void {
    if (cached) {
      console.warn('[admin:redis-emitter] connection lost — will reconnect on next publish');
      cached = null;
    }
  }
  client.on('error', (err: Error) => {
    console.error('[admin:redis-emitter]', err.message);
    resetCache();
  });
  client.on('end', resetCache);
  await client.connect();
  // 공식 example과 동일 패턴 — Emitter는 publish만 사용하므로 redis v4 client로 충분
  return new Emitter(client as unknown as ConstructorParameters<typeof Emitter>[0]);
}

export async function getEmitter(): Promise<Emitter> {
  if (!cached) {
    cached = createEmitter().catch((err: unknown) => {
      // 초기 연결 자체가 실패하면 rejected promise를 캐싱하지 않는다 (다음 호출이 재시도)
      cached = null;
      throw err;
    });
  }
  return cached;
}
