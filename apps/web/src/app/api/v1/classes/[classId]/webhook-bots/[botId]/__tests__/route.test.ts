import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findUnique: vi.fn() },
    webhookBot: { findFirst: vi.fn(), delete: vi.fn() },
    user: { update: vi.fn(), findUnique: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { PATCH, DELETE } from '../route';

const params = Promise.resolve({ classId: 'c1', botId: 'wb1' });
const patch = (body: unknown) => new Request('http://x', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

describe('webhook-bots [botId] PATCH/DELETE', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'admin', role: 'ADMIN' } });
    mockPrisma.webhookBot.findFirst.mockResolvedValue({ id: 'wb1', userId: 'b1', classId: 'c1' });
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(mockPrisma));
  });

  it('다른 클래스의 봇이면 404', async () => {
    mockPrisma.webhookBot.findFirst.mockResolvedValue(null);
    expect((await PATCH(patch({ name: 'x' }), { params })).status).toBe(404);
    expect((await DELETE(new Request('http://x', { method: 'DELETE' }), { params })).status).toBe(404);
  });

  it('이름 수정', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'b1', name: '새이름', avatarUrl: null, apiKey: 'k', isActive: true });
    const res = await PATCH(patch({ name: '새이름' }), { params });
    expect(res.status).toBe(200);
    expect(mockPrisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'b1' }, data: expect.objectContaining({ name: '새이름' }) }));
    const json = await res.json();
    expect(json.data.bot.name).toBe('새이름');
  });

  it('삭제: WebhookBot 제거 + 유저 비활성화·키 폐기', async () => {
    const res = await DELETE(new Request('http://x', { method: 'DELETE' }), { params });
    expect(res.status).toBe(200);
    expect(mockPrisma.webhookBot.delete).toHaveBeenCalledWith({ where: { id: 'wb1' } });
    expect(mockPrisma.user.update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'b1' }, data: expect.objectContaining({ isActive: false, apiKey: null }) }));
  });
});
