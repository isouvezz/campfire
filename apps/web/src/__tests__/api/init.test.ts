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

  it('should reject unauthenticated', async () => {
    const res = await fetch(`${BASE}/api/v1/init`);
    expect(res.status).toBe(401);
  });
});
