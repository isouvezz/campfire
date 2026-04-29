/**
 * Web → Socket.io redis emitter.
 *
 * API 서비스가 @socket.io/redis-adapter로 redis를 백엔드로 사용하므로,
 * web의 Next.js API Routes에서도 같은 redis로 socket.io 이벤트를 발행할 수 있다.
 * admin의 socket-emitter와 동일한 패턴.
 */

import { Emitter } from '@socket.io/redis-emitter';
import { createClient } from 'redis';

let cached: Promise<Emitter> | null = null;

async function createEmitter(): Promise<Emitter> {
  const url = process.env['REDIS_URL'] ?? 'redis://localhost:6379';
  const client = createClient({ url });

  function resetCache(): void {
    if (cached) {
      console.warn('[web:redis-emitter] connection lost — will reconnect on next publish');
      cached = null;
    }
  }
  client.on('error', (err: Error) => {
    console.error('[web:redis-emitter]', err.message);
    resetCache();
  });
  client.on('end', resetCache);
  await client.connect();
  return new Emitter(client as unknown as ConstructorParameters<typeof Emitter>[0]);
}

export async function getEmitter(): Promise<Emitter> {
  if (!cached) {
    cached = createEmitter().catch((err: unknown) => {
      cached = null;
      throw err;
    });
  }
  return cached;
}
