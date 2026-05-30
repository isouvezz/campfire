import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockPrisma } = vi.hoisted(() => ({ mockPrisma: { classInvitation: { findUnique: vi.fn() } } }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { GET } from '../route';
const ctx = (token: string) => ({ params: Promise.resolve({ token }) });
const future = new Date(Date.now() + 86400_000);
beforeEach(() => vi.clearAllMocks());
it('유효 토큰 → 200 + className/role', async () => {
  mockPrisma.classInvitation.findUnique.mockResolvedValue({ classId: 'c1', role: 'STUDENT', revokedAt: null, expiresAt: future, class: { name: '백엔드 5기' } });
  const res = await GET(new Request('http://x'), ctx('tok'));
  expect(res.status).toBe(200);
  expect((await res.json()).data).toMatchObject({ classId: 'c1', className: '백엔드 5기', role: 'STUDENT' });
});
it('없는 토큰 → 404', async () => {
  mockPrisma.classInvitation.findUnique.mockResolvedValue(null);
  expect((await GET(new Request('http://x'), ctx('nope'))).status).toBe(404);
});
it('만료 토큰 → 410', async () => {
  mockPrisma.classInvitation.findUnique.mockResolvedValue({ classId: 'c1', role: 'STUDENT', revokedAt: null, expiresAt: new Date(Date.now() - 1000), class: { name: 'x' } });
  expect((await GET(new Request('http://x'), ctx('tok'))).status).toBe(410);
});
