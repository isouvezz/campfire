import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestUser, cleanupTestData } from '../test-helpers';

const BASE = 'http://localhost:3000';

describe('POST /api/login', () => {
  beforeAll(async () => {
    await createTestUser({ email: 'auth-test@test.com', name: 'AuthTest', password: 'test1234' });
  });

  afterAll(async () => {
    await cleanupTestData();
  });

  it('should login with valid credentials', async () => {
    const res = await fetch(`${BASE}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'auth-test@test.com', password: 'test1234' }),
    });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.ok).toBe(true);
  });

  it('should reject invalid password', async () => {
    const res = await fetch(`${BASE}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'auth-test@test.com', password: 'wrong' }),
    });
    expect(res.status).toBe(401);
  });

  it('should reject missing fields', async () => {
    const res = await fetch(`${BASE}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: '' }),
    });
    expect(res.status).toBe(400);
  });

  it('should reject non-existent user', async () => {
    const res = await fetch(`${BASE}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'nobody@test.com', password: 'test1234' }),
    });
    expect(res.status).toBe(401);
  });
});
