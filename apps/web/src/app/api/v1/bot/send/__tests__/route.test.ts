import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockPrisma, mockEmitter, emitSpy } = vi.hoisted(() => {
  const emitSpy = vi.fn();
  return {
    emitSpy,
    mockEmitter: { to: vi.fn(() => ({ emit: emitSpy })) },
    mockPrisma: {
      user: { findUnique: vi.fn() },
      channel: { findUnique: vi.fn() },
      enrollment: { findUnique: vi.fn() },
      classBot: { findFirst: vi.fn() },
      webhookBot: { findFirst: vi.fn() },
      channelMember: { findUnique: vi.fn() },
      message: { create: vi.fn() },
    },
  };
});
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/socket-emitter', () => ({ getEmitter: () => Promise.resolve(mockEmitter) }));

import { POST } from '../route';

function req(body: unknown, apiKey = 'k1'): Request {
  return new Request('http://x', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey }, body: JSON.stringify(body) });
}

describe('POST /api/v1/bot/send — 인가', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockEmitter.to.mockReturnValue({ emit: emitSpy });
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'bot1', name: 'ALEX', globalRole: 'BOT' });
    mockPrisma.channel.findUnique.mockResolvedValue({ id: 'ch1', type: 'TEXT', classId: 'c1', isPrivate: false });
    mockPrisma.enrollment.findUnique.mockResolvedValue(null);
    mockPrisma.classBot.findFirst.mockResolvedValue(null);
    mockPrisma.webhookBot.findFirst.mockResolvedValue(null);
    mockPrisma.message.create.mockResolvedValue({
      id: 'm1', channelId: 'ch1', content: '안녕', createdAt: new Date('2026-06-02T00:00:00Z'),
      user: { id: 'bot1', name: 'ALEX', globalRole: 'BOT', avatarUrl: null },
    });
  });

  it('등록 안 된 봇이면 403', async () => {
    const res = await POST(req({ channelId: 'ch1', content: '안녕' }));
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error.message).toMatch(/registered/);
  });

  it('WebhookBot으로 등록돼 있으면 게시 + 실시간 emit', async () => {
    mockPrisma.webhookBot.findFirst.mockResolvedValue({ id: 'wb1' });
    const res = await POST(req({ channelId: 'ch1', content: '안녕' }));
    expect(res.status).toBe(201);
    expect(mockPrisma.message.create).toHaveBeenCalled();
    expect(mockEmitter.to).toHaveBeenCalledWith('channel:ch1');
    expect(emitSpy).toHaveBeenCalledWith('chat:message:received', expect.objectContaining({ id: 'm1', isBot: true }));
  });

  it('ClassBot으로 등록돼 있으면 게시 허용(기존 enrollment 누락 버그 해소)', async () => {
    mockPrisma.classBot.findFirst.mockResolvedValue({ id: 'cb1' });
    const res = await POST(req({ channelId: 'ch1', content: '안녕' }));
    expect(res.status).toBe(201);
  });

  it('DM 채널은 금지(403)', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ id: 'd1', type: 'DM', classId: 'c1', isPrivate: true });
    mockPrisma.webhookBot.findFirst.mockResolvedValue({ id: 'wb1' });
    const res = await POST(req({ channelId: 'd1', content: '안녕' }));
    expect(res.status).toBe(403);
  });

  it('공지 채널은 등록만 된 봇(관리역할 enrollment 없음)이면 403', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ id: 'a1', type: 'ANNOUNCEMENT', classId: 'c1', isPrivate: false });
    mockPrisma.webhookBot.findFirst.mockResolvedValue({ id: 'wb1' });
    const res = await POST(req({ channelId: 'a1', content: '공지' }));
    expect(res.status).toBe(403);
  });

  it('BOT 아닌 키면 401', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ id: 'u1', name: 'x', globalRole: 'USER' });
    const res = await POST(req({ channelId: 'ch1', content: '안녕' }));
    expect(res.status).toBe(401);
  });
});
