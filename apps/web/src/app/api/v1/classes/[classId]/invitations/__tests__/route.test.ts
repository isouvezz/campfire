import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: { enrollment: { findUnique: vi.fn() }, classInvitation: { create: vi.fn(), findMany: vi.fn() } },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/env', () => ({ env: { auth: { nextauthUrl: 'https://campfire.likelion.net' } } }));
import { POST, GET } from '../route';

const ctx = { params: Promise.resolve({ classId: 'c1' }) };
const future = new Date(Date.now() + 7 * 86400_000).toISOString();
function req(body: unknown) { return new Request('http://x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
  mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'MANAGER' });
  mockPrisma.classInvitation.create.mockResolvedValue({ id: 'inv1', classId: 'c1', role: 'STUDENT', token: 'tok', expiresAt: new Date(future), createdAt: new Date(), usedCount: 0 });
});

it('MANAGER가 STUDENT 초대 생성 → 201 + url', async () => {
  const res = await POST(req({ role: 'STUDENT', expiresAt: future }), ctx);
  expect(res.status).toBe(201);
  expect((await res.json()).data.url).toContain('/join/');
});
it('비ADMIN MANAGER 역할 초대 → 403', async () => {
  expect((await POST(req({ role: 'MANAGER', expiresAt: future }), ctx)).status).toBe(403);
});
it('과거 만료일 → 400', async () => {
  const past = new Date(Date.now() - 86400_000).toISOString();
  expect((await POST(req({ role: 'STUDENT', expiresAt: past }), ctx)).status).toBe(400);
});
it('상한 초과(>365일) → 400', async () => {
  const tooFar = new Date(Date.now() + 400 * 86400_000).toISOString();
  expect((await POST(req({ role: 'STUDENT', expiresAt: tooFar }), ctx)).status).toBe(400);
});
it('enrollment 없음 + 비ADMIN → 403', async () => {
  mockPrisma.enrollment.findUnique.mockResolvedValue(null);
  expect((await POST(req({ role: 'STUDENT', expiresAt: future }), ctx)).status).toBe(403);
});
