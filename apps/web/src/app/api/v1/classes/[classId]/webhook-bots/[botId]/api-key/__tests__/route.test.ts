import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findUnique: vi.fn() },
    webhookBot: { findFirst: vi.fn() },
    user: { update: vi.fn() },
  },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { POST } from '../route';

const params = Promise.resolve({ classId: 'c1', botId: 'wb1' });
const req = () => new Request('http://x', { method: 'POST' });

describe('webhook-bots [botId]/api-key 재발급', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'admin', role: 'ADMIN' } });
    mockPrisma.webhookBot.findFirst.mockResolvedValue({ id: 'wb1', userId: 'b1', classId: 'c1' });
  });

  it('재발급 후 새 키 1회 반환', async () => {
    const res = await POST(req(), { params });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(typeof json.data.apiKey).toBe('string');
    expect(mockPrisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'b1' }, data: expect.objectContaining({ apiKey: json.data.apiKey }) }));
  });

  it('없는 봇이면 404', async () => {
    mockPrisma.webhookBot.findFirst.mockResolvedValue(null);
    expect((await POST(req(), { params })).status).toBe(404);
  });

  it('학생이면 403', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
    expect((await POST(req(), { params })).status).toBe(403);
  });
});
