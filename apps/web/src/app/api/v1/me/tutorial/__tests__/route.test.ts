import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: { user: { findUnique: vi.fn(), update: vi.fn() } },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { GET, PATCH } from '../route';

beforeEach(() => {
  vi.resetAllMocks();
  mockAuth.mockResolvedValue({ user: { id: 'u-1' } });
});

describe('GET /api/v1/me/tutorial', () => {
  it('미인증 401', async () => {
    mockAuth.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(401);
  });
  it('seen=false (tutorialSeenAt null)', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ tutorialSeenAt: null });
    const res = await GET();
    expect(res.status).toBe(200);
    expect((await res.json()).data.seen).toBe(false);
  });
  it('seen=true (tutorialSeenAt 존재)', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ tutorialSeenAt: new Date() });
    const res = await GET();
    expect((await res.json()).data.seen).toBe(true);
  });
});

describe('PATCH /api/v1/me/tutorial', () => {
  it('미인증 401', async () => {
    mockAuth.mockResolvedValue(null);
    const res = await PATCH();
    expect(res.status).toBe(401);
  });
  it('이미 봤으면 update 안 함(멱등)', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ tutorialSeenAt: new Date('2026-01-01') });
    const res = await PATCH();
    expect(res.status).toBe(200);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });
  it('처음이면 now로 세팅', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ tutorialSeenAt: null });
    mockPrisma.user.update.mockResolvedValue({});
    const res = await PATCH();
    expect(res.status).toBe(200);
    expect(mockPrisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'u-1' } }),
    );
  });
});
