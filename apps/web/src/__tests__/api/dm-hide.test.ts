import { describe, it, expect, vi, beforeEach } from 'vitest';

// vi.mock은 file 최상단으로 hoist되므로 vi.hoisted로 mock 객체를 함께 끌어올린다.
const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    channel: { findUnique: vi.fn() },
    dmHide: { upsert: vi.fn() },
  },
}));

vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { DELETE } from '@/app/api/v1/dm/[channelId]/route';
import { NextRequest } from 'next/server';

function makeReq(channelId: string): NextRequest {
  return new NextRequest(`http://localhost/api/v1/dm/${channelId}`, { method: 'DELETE' });
}

function makeParams(channelId: string) {
  return { params: Promise.resolve({ channelId }) };
}

describe('DELETE /api/v1/dm/[channelId]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('인증 안된 경우 401', async () => {
    mockAuth.mockResolvedValue(null);
    const res = await DELETE(makeReq('c1'), makeParams('c1'));
    expect(res.status).toBe(401);
  });

  it('채널 없으면 404', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u1' } });
    mockPrisma.channel.findUnique.mockResolvedValue(null);
    const res = await DELETE(makeReq('c1'), makeParams('c1'));
    expect(res.status).toBe(404);
  });

  it('DM 채널 아니면 400', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u1' } });
    mockPrisma.channel.findUnique.mockResolvedValue({ id: 'c1', type: 'TEXT', name: 'general' });
    const res = await DELETE(makeReq('c1'), makeParams('c1'));
    expect(res.status).toBe(400);
  });

  it('본인이 DM 참가자 아니면 403', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u1' } });
    mockPrisma.channel.findUnique.mockResolvedValue({
      id: 'c1',
      type: 'DM',
      name: 'dm:other-user-1:other-user-2',
    });
    const res = await DELETE(makeReq('c1'), makeParams('c1'));
    expect(res.status).toBe(403);
  });

  it('정상 hide → upsert + 200', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u1' } });
    mockPrisma.channel.findUnique.mockResolvedValue({ id: 'c1', type: 'DM', name: 'dm:u1:u2' });
    mockPrisma.dmHide.upsert.mockResolvedValue({
      userId: 'u1',
      channelId: 'c1',
      hiddenAt: new Date(),
    });
    const res = await DELETE(makeReq('c1'), makeParams('c1'));
    expect(res.status).toBe(200);
    expect(mockPrisma.dmHide.upsert).toHaveBeenCalledWith({
      where: { userId_channelId: { userId: 'u1', channelId: 'c1' } },
      create: { userId: 'u1', channelId: 'c1' },
      update: expect.objectContaining({ hiddenAt: expect.any(Date) }),
    });
  });
});
