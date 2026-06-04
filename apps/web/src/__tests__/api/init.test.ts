import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestUser, createTestClass, enrollUser, authHeaders, cleanupTestData } from '../test-helpers';
import { prisma } from '@/lib/prisma';

const BASE = 'http://localhost:3000';

describe('GET /api/v1/init', () => {
  let headers: Record<string, string>;

  beforeAll(async () => {
    const user = await createTestUser({ email: 'init-test@test.com', name: 'InitTest', password: 'test1234' });
    const cls = await createTestClass('InitTestClass');
    await enrollUser(user.id, cls.id, 'STUDENT');
    await prisma.channel.create({ data: { classId: cls.id, name: 'init-ch', type: 'TEXT', position: 1000 } });
    headers = await authHeaders(user);
  });

  afterAll(async () => {
    await cleanupTestData();
  });

  it('should return classes and channels in one response', async () => {
    const res = await fetch(`${BASE}/api/v1/init`, { headers });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.classes).toHaveLength(1);
    expect(json.data.channels.length).toBeGreaterThanOrEqual(1);
  });

  it('should include position in channel data', async () => {
    const res = await fetch(`${BASE}/api/v1/init`, { headers });
    const json = await res.json();
    expect(json.data.channels[0]).toHaveProperty('position');
  });

  it('should include isPrivate in channel data', async () => {
    const res = await fetch(`${BASE}/api/v1/init`, { headers });
    const json = await res.json();
    expect(json.data.channels[0]).toHaveProperty('isPrivate');
  });

  it('should include per-user isFavorited/isHidden in channel data (새로고침 상태 일관성)', async () => {
    const res = await fetch(`${BASE}/api/v1/init`, { headers });
    const json = await res.json();
    expect(json.data.channels[0]).toHaveProperty('isFavorited');
    expect(json.data.channels[0]).toHaveProperty('isHidden');
  });

  it('should reject unauthenticated', async () => {
    const res = await fetch(`${BASE}/api/v1/init`);
    expect(res.status).toBe(401);
  });
});

describe('GET /api/v1/init?classId=', () => {
  let headers: Record<string, string>;
  let firstClassId: string;
  let secondClassId: string;

  beforeAll(async () => {
    const user = await createTestUser({ email: 'init-multi@test.com', name: 'InitMulti', password: 'test1234' });
    // first class — 더 오래된 createdAt이 되도록 먼저 생성
    const first = await createTestClass('InitFirst');
    await enrollUser(user.id, first.id, 'STUDENT');
    await prisma.channel.create({ data: { classId: first.id, name: 'first-ch', type: 'TEXT', position: 1000 } });
    firstClassId = first.id;
    // second class
    await new Promise((r) => setTimeout(r, 20));
    const second = await createTestClass('InitSecond');
    await enrollUser(user.id, second.id, 'STUDENT');
    await prisma.channel.create({ data: { classId: second.id, name: 'second-ch', type: 'TEXT', position: 1000 } });
    secondClassId = second.id;
    headers = await authHeaders(user);
  });

  afterAll(async () => {
    await cleanupTestData();
  });

  it('returns first enrolled class channels when classId is omitted', async () => {
    const res = await fetch(`${BASE}/api/v1/init`, { headers });
    const json = await res.json();
    expect(json.data.channels.every((c: { classId: string }) => c.classId === firstClassId)).toBe(true);
  });

  it('returns requested class channels when classId matches an enrollment', async () => {
    const res = await fetch(`${BASE}/api/v1/init?classId=${secondClassId}`, { headers });
    const json = await res.json();
    expect(json.data.channels.length).toBeGreaterThan(0);
    expect(json.data.channels.every((c: { classId: string }) => c.classId === secondClassId)).toBe(true);
  });

  it('falls back to first enrollment when classId does not match', async () => {
    const res = await fetch(`${BASE}/api/v1/init?classId=cls-does-not-exist`, { headers });
    const json = await res.json();
    expect(json.data.channels.every((c: { classId: string }) => c.classId === firstClassId)).toBe(true);
  });
});
