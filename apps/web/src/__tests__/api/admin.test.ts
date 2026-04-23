import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestUser, authHeaders, cleanupTestData } from '../test-helpers';

const BASE = 'http://localhost:3000';

describe('Admin API', () => {
  let adminHeaders: Record<string, string>;
  let userHeaders: Record<string, string>;

  beforeAll(async () => {
    const admin = await createTestUser({ email: 'admin-test@test.com', name: 'Admin', password: 'test1234', role: 'ADMIN' });
    const user = await createTestUser({ email: 'user-test@test.com', name: 'User', password: 'test1234' });
    adminHeaders = await authHeaders(admin);
    userHeaders = await authHeaders(user);
  });

  afterAll(async () => {
    await cleanupTestData();
  });

  it('should allow admin to view stats', async () => {
    const res = await fetch(`${BASE}/api/v1/admin/stats`, { headers: adminHeaders });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data).toHaveProperty('userCount');
    expect(json.data).toHaveProperty('classCount');
    expect(json.data).toHaveProperty('messageCount');
    expect(json.data).toHaveProperty('channelCount');
  });

  it('should reject non-admin from stats', async () => {
    const res = await fetch(`${BASE}/api/v1/admin/stats`, { headers: userHeaders });
    expect(res.status).toBe(403);
  });

  it('should allow admin to list users', async () => {
    const res = await fetch(`${BASE}/api/v1/admin/users`, { headers: adminHeaders });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.length).toBeGreaterThanOrEqual(2);
  });

  it('should allow admin to create class', async () => {
    const res = await fetch(`${BASE}/api/v1/admin/classes`, {
      method: 'POST',
      headers: { ...adminHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'AdminTestClass' }),
    });
    expect(res.status).toBe(201);
  });

  it('should reject non-admin creating class', async () => {
    const res = await fetch(`${BASE}/api/v1/admin/classes`, {
      method: 'POST',
      headers: { ...userHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'HackClass' }),
    });
    expect(res.status).toBe(403);
  });
});
