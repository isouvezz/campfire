/**
 * 분산 공유 고정 윈도 rate limiter (admin).
 *
 * 메모리 Map 기반 limiter는 프로세스마다 독립 카운터라 재시작/배포 시 리셋되고
 * 레플리카 확장 시 한도가 뚫린다. Redis 원자 카운터로 공유한다(web과 동일 패턴).
 * Redis 장애 시 fail-open(보호장치이지 인증 게이트가 아니므로 로그인 전체를 막지 않음).
 */

import { createClient, type RedisClientType } from 'redis';

let client: RedisClientType | undefined;

/** 연결 캐시 — 끊기면 비워서 다음 호출이 재연결(socket-emitter와 동일 패턴). */
function getClient(): RedisClientType {
  if (!client) {
    const url = process.env['REDIS_URL'] ?? 'redis://redis:6379';
    const c = createClient({ url }) as RedisClientType;
    c.on('error', (err: Error) => console.error('[admin:rate-limit]', err.message));
    c.on('end', () => {
      if (client === c) client = undefined;
    });
    client = c;
  }
  return client;
}

/**
 * 고정 윈도 카운터. windowSec 동안 limit회까지 허용. true=허용, false=한도 초과.
 * 키 생성 시 TTL을 원자적으로 박아(SET NX EX) TTL-loss로 인한 영구 잠금을 막는다.
 */
export async function redisRateLimit(key: string, limit: number, windowSec: number): Promise<boolean> {
  try {
    const c = getClient();
    if (!c.isOpen) await c.connect();
    const redisKey = `ratelimit:${key}`;
    await c.set(redisKey, '0', { NX: true, EX: windowSec });
    const count = await c.incr(redisKey);
    return count <= limit;
  } catch (err) {
    console.error('[admin:rate-limit] redis 불가 — fail-open:', (err as Error).message);
    return true;
  }
}
