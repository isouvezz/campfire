import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findUnique: vi.fn() },
    userChannelFavorite: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}));

vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { PATCH } from '../route';

function mockRequest(body: object) {
  return new Request('http://localhost/api/v1/users/me/favorites/reorder', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('PATCH /api/v1/users/me/favorites/reorder', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1' } });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ userId: 'u-1', classId: 'c-1' });
    mockPrisma.userChannelFavorite.findMany.mockResolvedValue([
      { channelId: 'ch-1', channel: { classId: 'c-1' } },
      { channelId: 'ch-2', channel: { classId: 'c-1' } },
      { channelId: 'ch-3', channel: { classId: 'c-1' } },
    ]);
    mockPrisma.$transaction.mockResolvedValue([]);
  });

  it('401 when not authenticated', async () => {
    mockAuth.mockResolvedValueOnce(null);
    const res = await PATCH(mockRequest({ classId: 'c-1', channelIds: ['ch-1'] }));
    expect(res.status).toBe(401);
  });

  it('400 when classId missing', async () => {
    const res = await PATCH(mockRequest({ channelIds: ['ch-1'] }));
    expect(res.status).toBe(400);
  });

  it('400 when channelIds is not array', async () => {
    const res = await PATCH(mockRequest({ classId: 'c-1', channelIds: 'ch-1' }));
    expect(res.status).toBe(400);
  });

  it('403 when not enrolled in class', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValueOnce(null);
    const res = await PATCH(mockRequest({ classId: 'c-1', channelIds: ['ch-1'] }));
    expect(res.status).toBe(403);
  });

  it('400 when channelIds contain non-favorited or wrong-class channels', async () => {
    const res = await PATCH(mockRequest({ classId: 'c-1', channelIds: ['ch-1', 'ch-999'] }));
    expect(res.status).toBe(400);
  });

  it('reorders successfully when all ids valid', async () => {
    const res = await PATCH(
      mockRequest({ classId: 'c-1', channelIds: ['ch-2', 'ch-3', 'ch-1'] }),
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.ok).toBe(true);
    expect(mockPrisma.$transaction).toHaveBeenCalled();
  });
});
