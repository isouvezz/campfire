import { createClient, type RedisClientType } from 'redis';
import { env } from '../env';

/** jti 1회용 저장 추상화 — 테스트 주입을 위해 인터페이스로 분리. */
export interface JtiStore {
  /** key가 없을 때만 ttl과 함께 설정하고 true. 이미 있으면 false. */
  setIfAbsent(key: string, ttlSec: number): Promise<boolean>;
}

/**
 * jti를 1회용으로 소비한다. 처음이면 true(통과), 이미 사용됐으면 false(거부).
 * ttlSec는 토큰 exp보다 약간 길게 잡아 만료 전 재사용을 차단한다.
 */
export async function consumeJti(store: JtiStore, jti: string, ttlSec: number): Promise<boolean> {
  return store.setIfAbsent(`sso:jti:${jti}`, ttlSec);
}

let client: RedisClientType | undefined;

/** 운영(web×2) 공유용 Redis 기반 JtiStore. socket-emitter.ts와 동일한 createClient 패턴. */
export async function getRedisJtiStore(): Promise<JtiStore> {
  if (!client) {
    client = createClient({ url: env.redis.url }) as RedisClientType;
    client.on('error', (err: Error) => console.error('[sso:jti-store]', err.message));
  }
  if (!client.isOpen) await client.connect();
  const c = client;
  return {
    async setIfAbsent(key: string, ttlSec: number) {
      const res = await c.set(key, '1', { NX: true, EX: ttlSec });
      return res === 'OK';
    },
  };
}
