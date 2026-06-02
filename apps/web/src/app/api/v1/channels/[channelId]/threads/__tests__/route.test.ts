import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma, mockCanAccess } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    channel: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    message: { groupBy: vi.fn(), findMany: vi.fn() },
  },
  mockCanAccess: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/permissions/channel-access', () => ({ canAccessChannelContent: mockCanAccess }));

import { GET } from '../route';

const ctx = (channelId: string) => ({ params: Promise.resolve({ channelId }) });
const req = () => new Request('http://x');

describe('GET channels/[channelId]/threads — 접근 판정', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
    mockPrisma.message.groupBy.mockResolvedValue([]);
    mockPrisma.message.findMany.mockResolvedValue([]);
    mockCanAccess.mockResolvedValue(true);
  });

  it('DM: 참여자면 200 (enrollment 불필요)', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'c1', type: 'DM', name: 'dm:u1:u2', isPrivate: true });
    const res = await GET(req() as never, ctx('ch1') as never);
    expect(res.status).toBe(200);
    expect(mockPrisma.enrollment.findUnique).not.toHaveBeenCalled();
  });

  it('DM: 비참여자면 403', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'c1', type: 'DM', name: 'dm:u8:u9', isPrivate: true });
    const res = await GET(req() as never, ctx('ch1') as never);
    expect(res.status).toBe(403);
  });

  it('일반 채널: 미가입이면 403', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'c1', type: 'TEXT', name: '일반', isPrivate: false });
    mockPrisma.enrollment.findUnique.mockResolvedValue(null);
    const res = await GET(req() as never, ctx('ch1') as never);
    expect(res.status).toBe(403);
  });

  it('일반 채널: 가입+접근가능이면 200', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'c1', type: 'TEXT', name: '일반', isPrivate: false });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
    const res = await GET(req() as never, ctx('ch1') as never);
    expect(res.status).toBe(200);
  });
});
