import { describe, it, expect, vi, beforeEach } from 'vitest';

// redis·env 목 — 실제 Redis 없이 클레임 로직(키/TTL/fail-safe) 검증.
const fake = {
  isOpen: true,
  connect: vi.fn(async () => {}),
  set: vi.fn(async () => 'OK'),
  exists: vi.fn(async () => 0),
  on: vi.fn(),
};
vi.mock('redis', () => ({ createClient: vi.fn(() => fake) }));
vi.mock('./env', () => ({ env: { redis: { url: 'redis://localhost:6379' } } }));

import { setCameraClaim, hasCameraClaim } from './camera-claim.js';

beforeEach(() => {
  fake.isOpen = true;
  fake.set.mockReset().mockResolvedValue('OK');
  fake.exists.mockReset().mockResolvedValue(0);
  fake.connect.mockReset().mockResolvedValue(undefined);
});

describe('setCameraClaim', () => {
  it('키 cam:claim:<userId>:<jobId> 에 TTL 120s로 기록', async () => {
    await setCameraClaim('u1', 'job-1');
    expect(fake.set).toHaveBeenCalledWith('cam:claim:u1:job-1', '1', { EX: 120 });
  });
  it('Redis set 실패해도 throw 안 함(캡쳐 흐름 무방해)', async () => {
    fake.set.mockRejectedValueOnce(new Error('redis down'));
    await expect(setCameraClaim('u1', 'job-1')).resolves.toBeUndefined();
  });
});

describe('hasCameraClaim', () => {
  it('exists=1이면 true(카메라 켜진 기기 있음)', async () => {
    fake.exists.mockResolvedValueOnce(1);
    expect(await hasCameraClaim('u1', 'job-1')).toBe(true);
    expect(fake.exists).toHaveBeenCalledWith('cam:claim:u1:job-1');
  });
  it('exists=0이면 false', async () => {
    fake.exists.mockResolvedValueOnce(0);
    expect(await hasCameraClaim('u1', 'job-1')).toBe(false);
  });
  it('Redis 장애 시 false 폴백(기존 캡쳐완료 판정으로 자연 폴백)', async () => {
    fake.exists.mockRejectedValueOnce(new Error('redis down'));
    expect(await hasCameraClaim('u1', 'job-1')).toBe(false);
  });
});
