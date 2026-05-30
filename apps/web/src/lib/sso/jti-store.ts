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

// 연결을 Promise로 캐시. error/end 또는 connect 실패 시 null로 리셋해 다음 호출이 새 client를
// 만들도록 한다(Redis 재시작/끊김 후에도 자가 복구). stt-pool.ts와 동일 패턴.
let cachedClient: Promise<RedisClientType> | null = null;

function getClient(): Promise<RedisClientType> {
  if (cachedClient) return cachedClient;
  const create = async (): Promise<RedisClientType> => {
    const client: RedisClientType = createClient({ url: env.redis.url });
    client.on('error', (err: Error) => {
      console.error('[sso:jti-store] redis error:', err.message);
      cachedClient = null;
    });
    client.on('end', () => {
      cachedClient = null;
    });
    await client.connect();
    return client;
  };
  cachedClient = create().catch((err: unknown) => {
    cachedClient = null;
    throw err;
  });
  return cachedClient;
}

/** 운영(web×2) 공유용 Redis 기반 JtiStore. */
export async function getRedisJtiStore(): Promise<JtiStore> {
  const client = await getClient();
  return {
    async setIfAbsent(key: string, ttlSec: number) {
      const res = await client.set(key, '1', { NX: true, EX: ttlSec });
      return res === 'OK';
    },
  };
}

/** test-only: cached client 초기화. */
export function _resetForTests(): void {
  cachedClient = null;
}
