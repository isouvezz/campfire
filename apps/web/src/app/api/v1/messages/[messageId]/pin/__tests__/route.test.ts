import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    message: { findUnique: vi.fn(), update: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    channelMember: { findUnique: vi.fn() },
    groupMember: { findMany: vi.fn() },
    channelGroup: { findFirst: vi.fn() },
    channel: { findUnique: vi.fn() },
  },
}));

vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { POST } from '../route';

function ctx() {
  return { params: Promise.resolve({ messageId: 'm-1' }) };
}
function req() {
  return new Request('http://localhost/api/v1/messages/m-1/pin', { method: 'POST' });
}

// 공개(비private) TEXT 채널 메시지 — canAccessChannelContent는 통과시킴
function publicTextMessage(role: string) {
  mockPrisma.message.findUnique.mockResolvedValue({
    id: 'm-1', channelId: 'ch-1', pinnedAt: null,
    channel: { classId: 'c-1', type: 'TEXT', name: 'general', isPrivate: false, allowManagerBypass: false },
  });
  mockPrisma.enrollment.findUnique.mockResolvedValue({ userId: 'u-1', classId: 'c-1', role });
  mockPrisma.message.update.mockResolvedValue({ id: 'm-1', pinnedAt: new Date() });
}

describe('POST /api/v1/messages/:messageId/pin 권한', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'USER' } });
  });

  it('STUDENT는 비DM 채널에서 403', async () => {
    publicTextMessage('STUDENT');
    const res = await POST(req(), ctx());
    expect(res.status).toBe(403);
    expect(mockPrisma.message.update).not.toHaveBeenCalled();
  });

  it('INSTRUCTOR는 403 (매니저 전용)', async () => {
    publicTextMessage('INSTRUCTOR');
    const res = await POST(req(), ctx());
    expect(res.status).toBe(403);
    expect(mockPrisma.message.update).not.toHaveBeenCalled();
  });

  it('MANAGER는 200 + 토글', async () => {
    publicTextMessage('MANAGER');
    const res = await POST(req(), ctx());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.action).toBe('pinned');
  });

  it('글로벌 ADMIN은 STUDENT enrollment여도 200', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'ADMIN' } });
    publicTextMessage('STUDENT');
    const res = await POST(req(), ctx());
    expect(res.status).toBe(200);
  });

  it('DM 참가자는 management 아님에도 200', async () => {
    mockPrisma.message.findUnique.mockResolvedValue({
      id: 'm-1', channelId: 'dm-1', pinnedAt: null,
      channel: { classId: 'c-1', type: 'DM', name: 'dm:u-1:u-2', isPrivate: true, allowManagerBypass: false },
    });
    mockPrisma.message.update.mockResolvedValue({ id: 'm-1', pinnedAt: new Date() });
    const res = await POST(req(), ctx());
    expect(res.status).toBe(200);
  });
});
