import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestUser, createTestClass, enrollUser, authHeaders, cleanupTestData } from '../test-helpers';

const BASE = 'http://localhost:3000';

describe('GET /api/v1/classes', () => {
  let headers: Record<string, string>;

  beforeAll(async () => {
    const user = await createTestUser({ email: 'class-test@test.com', name: 'ClassTest', password: 'test1234' });
    const cls = await createTestClass('TestClass');
    await enrollUser(user.id, cls.id, 'STUDENT');
    headers = await authHeaders(user);
  });

  afterAll(async () => {
    await cleanupTestData();
  });

  it('should return enrolled classes', async () => {
    const res = await fetch(`${BASE}/api/v1/classes`, { headers });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data).toHaveLength(1);
    expect(json.data[0].className).toBe('TestClass');
  });

  it('should reject unauthenticated', async () => {
    const res = await fetch(`${BASE}/api/v1/classes`);
    expect(res.status).toBe(401);
  });
});
