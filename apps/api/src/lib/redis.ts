import { createClient, type RedisClientType } from 'redis';
import { config } from '../config/env.js';

interface RedisClients {
  pub: RedisClientType;
  sub: RedisClientType;
}

export function createRedisClients(): RedisClients {
  const pub: RedisClientType = createClient({ url: config.redis.url });
  const sub: RedisClientType = pub.duplicate() as RedisClientType;

  pub.on('error', (err: Error) => console.error('[redis:pub]', err.message));
  sub.on('error', (err: Error) => console.error('[redis:sub]', err.message));

  return { pub, sub };
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

export async function connectRedis(): Promise<RedisClients> {
  const { pub, sub } = createRedisClients();
  await withTimeout(
    Promise.all([pub.connect(), sub.connect()]),
    5000,
    'Redis connect',
  );
  return { pub, sub };
}
