/**
 * Web → Socket.io redis emitter.
 *
 * API 서비스가 @socket.io/redis-adapter로 redis를 백엔드로 사용하므로,
 * web의 Next.js API Routes에서도 같은 redis로 socket.io 이벤트를 발행할 수 있다.
 * admin의 socket-emitter와 동일한 패턴.
 */

import { Emitter } from '@socket.io/redis-emitter';
import { createClient } from 'redis';
import { env } from './env';

let cached: Promise<Emitter> | null = null;

async function createEmitter(): Promise<Emitter> {
  const client = createClient({ url: env.redis.url });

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

/**
 * 영향받는 사용자들에게 channel:access:changed 이벤트 발화.
 * 클라이언트는 수신 시 채널 목록을 re-fetch하여 접근 가능 채널 반영.
 */
export async function emitChannelAccessChanged(userIds: string[]): Promise<void> {
  if (userIds.length === 0) return;
  const emitter = await getEmitter();
  for (const userId of userIds) {
    emitter.to(`user:${userId}`).emit('channel:access:changed');
  }
}
