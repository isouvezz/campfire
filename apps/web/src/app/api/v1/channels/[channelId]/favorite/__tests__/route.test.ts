import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma } = vi.hoisted(() => {
  const mockPrisma = {
    channel: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    userChannelFavorite: {
      findUnique: vi.fn(),
      delete: vi.fn(),
      create: vi.fn(),
      aggregate: vi.fn(),
    },
    channelHide: { deleteMany: vi.fn() },
    $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma)),
  };
  return { mockAuth: vi.fn(), mockPrisma };
});

vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { POST } from '../route';

function mockRequest() {
  return new Request('http://localhost/api/v1/channels/ch-1/favorite', { method: 'POST' });
}
function mockCtx() {
  return { params: Promise.resolve({ channelId: 'ch-1' }) };
}

describe('POST /api/v1/channels/:channelId/favorite', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1' } });
    mockPrisma.channel.findUnique.mockResolvedValue({ id: 'ch-1', classId: 'c-1', type: 'TEXT' });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ userId: 'u-1', classId: 'c-1' });
  });

  it('401 when not authenticated', async () => {
    mockAuth.mockResolvedValueOnce(null);
    const res = await POST(mockRequest(), mockCtx());
    expect(res.status).toBe(401);
  });

  it('404 when channel not found', async () => {
    mockPrisma.channel.findUnique.mockResolvedValueOnce(null);
    const res = await POST(mockRequest(), mockCtx());
    expect(res.status).toBe(404);
  });

  it('403 when not enrolled in channel class', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValueOnce(null);
    const res = await POST(mockRequest(), mockCtx());
    expect(res.status).toBe(403);
  });

  it('400 when channel type is not TEXT/ANNOUNCEMENT', async () => {
    mockPrisma.channel.findUnique.mockResolvedValueOnce({ id: 'ch-1', classId: 'c-1', type: 'VOICE' });
    const res = await POST(mockRequest(), mockCtx());
    expect(res.status).toBe(400);
  });

  it('adds favorite when not exists (max+1 position)', async () => {
    mockPrisma.userChannelFavorite.findUnique.mockResolvedValueOnce(null);
    mockPrisma.userChannelFavorite.aggregate.mockResolvedValueOnce({ _max: { position: 4 } });
    mockPrisma.userChannelFavorite.create.mockResolvedValueOnce({ id: 'f-1', position: 5 });

    const res = await POST(mockRequest(), mockCtx());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.favorited).toBe(true);
    expect(json.data.position).toBe(5);
    expect(mockPrisma.userChannelFavorite.create).toHaveBeenCalled();
    // 즐겨찾기+숨김 동시 불가 — 즐겨찾기 시 숨김 자동 해제
    expect(mockPrisma.channelHide.deleteMany).toHaveBeenCalledWith({ where: { userId: 'u-1', channelId: 'ch-1' } });
  });

  it('first favorite gets position 0', async () => {
    mockPrisma.userChannelFavorite.findUnique.mockResolvedValueOnce(null);
    mockPrisma.userChannelFavorite.aggregate.mockResolvedValueOnce({ _max: { position: null } });
    mockPrisma.userChannelFavorite.create.mockResolvedValueOnce({ id: 'f-1', position: 0 });

    const res = await POST(mockRequest(), mockCtx());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.position).toBe(0);
  });

  it('removes favorite when already exists', async () => {
    mockPrisma.userChannelFavorite.findUnique.mockResolvedValueOnce({ id: 'f-1', position: 3 });

    const res = await POST(mockRequest(), mockCtx());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.favorited).toBe(false);
    expect(mockPrisma.userChannelFavorite.delete).toHaveBeenCalled();
  });
});
