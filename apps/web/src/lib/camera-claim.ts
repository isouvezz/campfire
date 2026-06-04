/**
 * 카메라 캡쳐 멀티 디바이스 "카메라 켜짐" 클레임 (Redis TTL).
 *
 * 문제: 카메라 OFF 기기의 알림 억제 판정이 "다른 기기의 캡쳐 업로드 완료(6s 유예 내)"
 * 기준이라, 카메라 켜진 기기의 업로드가 느리거나(워밍업·모바일망) 캡쳐가 실패하면
 * 켜져 있는데도 오알림이 떴다.
 *
 * 해결: 카메라 켜진 기기가 capture-request를 받는 즉시(느린 캡쳐 전에) 이 클레임을 기록한다.
 * OFF 기기는 캡쳐완료가 아니라 이 클레임으로 판단 → "하나라도 카메라 켜져있으면 알림 안 보냄"이
 * 업로드 속도·성공과 무관하게 보장된다.
 *
 * Redis 장애 시: set은 무시(fail-safe), exists는 false → 기존 캡쳐완료 판정으로 자연 폴백.
 */

import { createClient, type RedisClientType } from 'redis';
import { env } from './env';

let client: RedisClientType | undefined;

/** 연결 캐시 — 끊기면 비워 다음 호출이 재연결(redis-rate-limit/socket-emitter와 동일 패턴). */
function getClient(): RedisClientType {
  if (!client) {
    const c = createClient({ url: env.redis.url }) as RedisClientType;
    c.on('error', (err: Error) => console.error('[camera-claim]', err.message));
    c.on('end', () => {
      if (client === c) client = undefined;
    });
    client = c;
  }
  return client;
}

// 캡쳐 job은 10분 주기·단명. OFF 기기는 6s 유예 후 확인하므로 120s면 충분히 덮고 자동 만료.
const CLAIM_TTL_SEC = 120;

function claimKey(userId: string, jobId: string): string {
  return `cam:claim:${userId}:${jobId}`;
}

/** 카메라 켜진 기기가 캡쳐 시작 전 "켜짐"을 기록. 실패해도 캡쳐 본 흐름 방해 안 함. */
export async function setCameraClaim(userId: string, jobId: string): Promise<void> {
  try {
    const c = getClient();
    if (!c.isOpen) await c.connect();
    await c.set(claimKey(userId, jobId), '1', { EX: CLAIM_TTL_SEC });
  } catch (err) {
    console.error('[camera-claim] set 실패(무시):', (err as Error).message);
  }
}

/** 이 유저가 이 job에 카메라 켜진 기기를 보유 중인지(클레임 존재). Redis 장애 시 false. */
export async function hasCameraClaim(userId: string, jobId: string): Promise<boolean> {
  try {
    const c = getClient();
    if (!c.isOpen) await c.connect();
    return (await c.exists(claimKey(userId, jobId))) === 1;
  } catch (err) {
    console.error('[camera-claim] exists 실패(false 폴백):', (err as Error).message);
    return false;
  }
}
