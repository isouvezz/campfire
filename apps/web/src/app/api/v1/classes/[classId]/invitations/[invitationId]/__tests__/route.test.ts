import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma } = vi.hoisted(() => ({ mockAuth: vi.fn(), mockPrisma: { enrollment: { findUnique: vi.fn() }, classInvitation: { updateMany: vi.fn() } } }));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { DELETE } from '../route';
const ctx = { params: Promise.resolve({ classId: 'c1', invitationId: 'inv1' }) };
beforeEach(() => { vi.clearAllMocks(); mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'USER' } }); mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'MANAGER' }); mockPrisma.classInvitation.updateMany.mockResolvedValue({ count: 1 }); });
it('MANAGER 폐기 → 200, classId scope + revokedAt', async () => {
  const res = await DELETE(new Request('http://x', { method: 'DELETE' }), ctx);
  expect(res.status).toBe(200);
  const arg = mockPrisma.classInvitation.updateMany.mock.calls[0]![0];
  expect(arg.where).toMatchObject({ id: 'inv1', classId: 'c1' });
  expect(arg.data.revokedAt).toBeInstanceOf(Date);
});
it('STUDENT(비관리) → 403', async () => {
  mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
  expect((await DELETE(new Request('http://x', { method: 'DELETE' }), ctx)).status).toBe(403);
});
