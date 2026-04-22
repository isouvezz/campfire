import { createClient, type RedisClientType } from 'redis';
import { config } from '../config/env.js';

export const pubClient: RedisClientType = createClient({ url: config.redis.url });
export const subClient: RedisClientType = pubClient.duplicate() as RedisClientType;

export async function connectRedis(): Promise<void> {
  await Promise.all([pubClient.connect(), subClient.connect()]);
}
