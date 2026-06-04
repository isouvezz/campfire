import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma } = vi.hoisted(() => {
  const mockPrisma = {
    channel: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    channelHide: { upsert: vi.fn(), deleteMany: vi.fn() },
    userChannelFavorite: { deleteMany: vi.fn() },
    $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma)),
  };
  return { mockAuth: vi.fn(), mockPrisma };
});

vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { POST, DELETE } from '../route';

function mockRequest(method: string) {
  return new Request('http://localhost/api/v1/channels/ch-1/hide', { method });
}
function mockCtx() {
  return { params: Promise.resolve({ channelId: 'ch-1' }) };
}

beforeEach(() => {
  vi.resetAllMocks();
  mockAuth.mockResolvedValue({ user: { id: 'u-1' } });
  mockPrisma.channel.findUnique.mockResolvedValue({ id: 'ch-1', classId: 'c-1', type: 'TEXT' });
  mockPrisma.enrollment.findUnique.mockResolvedValue({ userId: 'u-1', classId: 'c-1' });
  mockPrisma.$transaction.mockImplementation((fn: (tx: unknown) => unknown) => fn(mockPrisma));
});

describe('POST /api/v1/channels/:channelId/hide', () => {
  it('숨김 시 ChannelHide upsert + 같은 채널 즐겨찾기 삭제', async () => {
    const res = await POST(mockRequest('POST'), mockCtx());
    expect(res.status).toBe(200);
    expect(mockPrisma.channelHide.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_channelId: { userId: 'u-1', channelId: 'ch-1' } },
      }),
    );
    expect(mockPrisma.userChannelFavorite.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u-1', channelId: 'ch-1' },
    });
  });

  it('미인증이면 401', async () => {
    mockAuth.mockResolvedValueOnce(null);
    const res = await POST(mockRequest('POST'), mockCtx());
    expect(res.status).toBe(401);
  });

  it('채널 없으면 404', async () => {
    mockPrisma.channel.findUnique.mockResolvedValueOnce(null);
    const res = await POST(mockRequest('POST'), mockCtx());
    expect(res.status).toBe(404);
  });

  it('enrollment 없으면 403', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValueOnce(null);
    const res = await POST(mockRequest('POST'), mockCtx());
    expect(res.status).toBe(403);
  });

  it('VOICE 채널은 400 (숨김 미지원)', async () => {
    mockPrisma.channel.findUnique.mockResolvedValueOnce({ id: 'ch-1', classId: 'c-1', type: 'VOICE' });
    const res = await POST(mockRequest('POST'), mockCtx());
    expect(res.status).toBe(400);
    expect(mockPrisma.channelHide.upsert).not.toHaveBeenCalled();
  });
});

describe('DELETE /api/v1/channels/:channelId/hide', () => {
  it('숨김 해제 시 deleteMany 호출', async () => {
    const res = await DELETE(mockRequest('DELETE'), mockCtx());
    expect(res.status).toBe(200);
    expect(mockPrisma.channelHide.deleteMany).toHaveBeenCalledWith({
      where: { userId: 'u-1', channelId: 'ch-1' },
    });
  });
});
