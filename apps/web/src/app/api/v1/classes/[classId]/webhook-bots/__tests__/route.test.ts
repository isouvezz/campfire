import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findUnique: vi.fn() },
    class: { findUnique: vi.fn() },
    webhookBot: { findMany: vi.fn(), create: vi.fn() },
    user: { create: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { GET, POST } from '../route';

const params = Promise.resolve({ classId: 'c1' });
const post = (body: unknown) => new Request('http://x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

describe('webhook-bots GET/POST', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'admin', role: 'ADMIN' } });
    mockPrisma.class.findUnique.mockResolvedValue({ id: 'c1', name: '클래스' });
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(mockPrisma));
  });

  it('학생이면 403', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
    expect((await GET(new Request('http://x'), { params })).status).toBe(403);
  });

  it('목록은 hasApiKey만 노출(키 값 없음)', async () => {
    mockPrisma.webhookBot.findMany.mockResolvedValue([
      { id: 'wb1', user: { id: 'b1', name: 'ALEX', avatarUrl: null, apiKey: 'secret', isActive: true } },
    ]);
    const res = await GET(new Request('http://x'), { params });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.bots[0]).toEqual({ id: 'wb1', userId: 'b1', name: 'ALEX', avatarUrl: null, hasApiKey: true, isActive: true });
    expect(JSON.stringify(json)).not.toContain('secret');
  });

  it('생성: 봇 유저+WebhookBot 생성, apiKey 1회 반환', async () => {
    mockPrisma.user.create.mockResolvedValue({ id: 'b1', name: 'ALEX', avatarUrl: null });
    mockPrisma.webhookBot.create.mockResolvedValue({ id: 'wb1', userId: 'b1' });
    const res = await POST(post({ name: 'ALEX' }), { params });
    expect(res.status).toBe(201);
    const json = await res.json();
    expect(typeof json.data.apiKey).toBe('string');
    expect(json.data.bot.name).toBe('ALEX');
    expect(mockPrisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ globalRole: 'BOT', apiKey: json.data.apiKey }) }),
    );
  });

  it('이름 비면 400', async () => {
    const res = await POST(post({ name: '  ' }), { params });
    expect(res.status).toBe(400);
  });
});
