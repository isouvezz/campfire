import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestUser, createTestClass, enrollUser, authHeaders, cleanupTestData } from '../test-helpers';
import { prisma } from '@/lib/prisma';

const BASE = 'http://localhost:3000';

describe('Messages API', () => {
  let headers: Record<string, string>;
  let channelId: string;
  let userId: string;

  beforeAll(async () => {
    const user = await createTestUser({ email: 'msg-test@test.com', name: 'MsgTest', password: 'test1234' });
    userId = user.id;
    const cls = await createTestClass('MsgTestClass');
    await enrollUser(user.id, cls.id, 'STUDENT');
    headers = await authHeaders(user);

    const ch = await prisma.channel.create({ data: { classId: cls.id, name: 'msg-test', type: 'TEXT', position: 1000 } });
    channelId = ch.id;
  });

  afterAll(async () => {
    await cleanupTestData();
  });

  it('should send a message', async () => {
    const res = await fetch(`${BASE}/api/v1/channels/${channelId}/messages`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ channelId, content: 'Hello World' }),
    });
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(json.data.content).toBe('Hello World');
    expect(json.data.userName).toBe('MsgTest');
    expect(json.data.isBot).toBe(false);
  });

  it('should get messages with pagination', async () => {
    const res = await fetch(`${BASE}/api/v1/channels/${channelId}/messages?limit=10`, { headers });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.length).toBeGreaterThanOrEqual(1);
    expect(json.meta.pagination).toBeDefined();
    expect(json.meta.pagination.hasMore).toBe(false);
  });

  it('should include reactions in message response', async () => {
    const res = await fetch(`${BASE}/api/v1/channels/${channelId}/messages?limit=1`, { headers });
    const json = await res.json();
    expect(json.data[0]).toHaveProperty('reactions');
    expect(Array.isArray(json.data[0].reactions)).toBe(true);
  });

  it('should reject unauthenticated message send', async () => {
    const res = await fetch(`${BASE}/api/v1/channels/${channelId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channelId, content: 'hack' }),
    });
    expect(res.status).toBe(401);
  });

  it('should reject empty content', async () => {
    const res = await fetch(`${BASE}/api/v1/channels/${channelId}/messages`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ channelId, content: '' }),
    });
    expect(res.status).toBe(400);
  });

  it('should reject message to non-existent channel', async () => {
    const res = await fetch(`${BASE}/api/v1/channels/non-existent/messages`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ channelId: 'non-existent', content: 'test' }),
    });
    expect(res.status).toBe(404);
  });
});
