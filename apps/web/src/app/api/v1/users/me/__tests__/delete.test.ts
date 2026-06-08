import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma, mockLogAudit } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findMany: vi.fn() },
    user: { update: vi.fn() },
    deviceToken: { deleteMany: vi.fn() },
    externalIdentity: { deleteMany: vi.fn() },
    capture: { deleteMany: vi.fn() },
    captureSkip: { deleteMany: vi.fn() },
    $transaction: vi.fn(async (ops: unknown[]) => ops),
  },
  mockLogAudit: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/audit', () => ({ logAudit: mockLogAudit }));

import { DELETE } from '../route';

beforeEach(() => {
  vi.clearAllMocks();
  mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
  mockPrisma.enrollment.findMany.mockResolvedValue([{ role: 'STUDENT' }]);
  mockPrisma.$transaction.mockImplementation(async (ops: unknown[]) => ops);
});

describe('DELETE /api/v1/users/me', () => {
  it('미인증 401', async () => {
    mockAuth.mockResolvedValueOnce(null);
    expect((await DELETE()).status).toBe(401);
  });
  it('글로벌 ADMIN 차단(409)', async () => {
    mockAuth.mockResolvedValueOnce({ user: { id: 'u1', role: 'ADMIN' } });
    const res = await DELETE();
    expect(res.status).toBe(409);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });
  it('관리역할(MANAGER) 보유 차단(409)', async () => {
    mockPrisma.enrollment.findMany.mockResolvedValueOnce([{ role: 'MANAGER' }]);
    const res = await DELETE();
    expect(res.status).toBe(409);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });
  it('강사(INSTRUCTOR) 보유 차단(409)', async () => {
    mockPrisma.enrollment.findMany.mockResolvedValueOnce([{ role: 'INSTRUCTOR' }]);
    const res = await DELETE();
    expect(res.status).toBe(409);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });
  it('보조강사(ASSISTANT) 보유 차단(409)', async () => {
    mockPrisma.enrollment.findMany.mockResolvedValueOnce([{ role: 'ASSISTANT' }]);
    const res = await DELETE();
    expect(res.status).toBe(409);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });
  it('일반 사용자 — 익명화/자식삭제/세션무효화', async () => {
    const res = await DELETE();
    expect(res.status).toBe(200);
    expect(mockPrisma.deviceToken.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(mockPrisma.externalIdentity.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(mockPrisma.capture.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    expect(mockPrisma.captureSkip.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u1' } });
    const upd = mockPrisma.user.update.mock.calls[0]![0];
    expect(upd.where).toEqual({ id: 'u1' });
    expect(upd.data.email).toBe('deleted+u1@deleted.invalid');
    expect(upd.data.name).toBe('탈퇴한 사용자');
    expect(upd.data.passwordHash).toBeNull();
    expect(upd.data.isActive).toBe(false);
    expect(upd.data.sessionVersion).toEqual({ increment: 1 });
    expect(mockLogAudit).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u1', action: 'ACCOUNT_DELETE' }));
  });
});
