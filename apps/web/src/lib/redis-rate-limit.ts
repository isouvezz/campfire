/**
 * 분산(web×2) 공유 고정 윈도 rate limiter.
 *
 * 기존 메모리 Map 기반 limiter는 web 레플리카마다 독립 카운터라 replicas=2에서 한도가
 * 사실상 2배로 뚫렸다(H3). Redis INCR+EXPIRE 원자 카운터로 모든 레플리카가 한 카운터를
 * 공유하게 한다.
 *
 * Redis 장애 시 fail-open(요청 허용): rate limit은 보호장치이지 인증 게이트가 아니므로,
 * Redis 다운으로 로그인 전체를 막아 자초한 장애를 만들지 않는다.
 */

import { createClient, type RedisClientType } from 'redis';
import { env } from './env';

let client: RedisClientType | undefined;

/** 연결 캐시 — 끊기면 비워서 다음 호출이 재연결(socket-emitter/jti-store와 동일 패턴). */
function getClient(): RedisClientType {
  if (!client) {
    const c = createClient({ url: env.redis.url }) as RedisClientType;
    c.on('error', (err: Error) => console.error('[rate-limit]', err.message));
    c.on('end', () => {
      if (client === c) client = undefined;
    });
    client = c;
  }
  return client;
}

/**
 * 고정 윈도 카운터. windowSec 동안 limit회까지 허용.
 * @param key  카운터 식별자(예: `login:<ip>`)
 * @param limit  윈도 내 최대 허용 횟수
 * @param windowSec  윈도 길이(초)
 * @returns true=허용, false=한도 초과
 */
export async function redisRateLimit(key: string, limit: number, windowSec: number): Promise<boolean> {
  try {
    const c = getClient();
    if (!c.isOpen) await c.connect();
    const redisKey = `ratelimit:${key}`;
    // 키가 없을 때만 TTL과 함께 0으로 생성(SET NX EX) → 그 다음 INCR.
    // INCR 후 별도 EXPIRE 방식은 EXPIRE가 실패하면 TTL 없는 영구 카운터가 남아
    // 해당 IP가 영구히 잠기는 경합이 있었다. 생성 시점에 TTL을 원자적으로 박아 방지한다.
    await c.set(redisKey, '0', { NX: true, EX: windowSec });
    const count = await c.incr(redisKey);
    return count <= limit;
  } catch (err) {
    console.error('[rate-limit] redis 불가 — fail-open:', (err as Error).message);
    return true;
  }
}
