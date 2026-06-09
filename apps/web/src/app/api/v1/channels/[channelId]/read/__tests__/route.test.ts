import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma, mockCanAccess } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    channel: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    message: { findFirst: vi.fn() },
    channelReadState: { upsert: vi.fn() },
    notification: { updateMany: vi.fn() },
  },
  mockCanAccess: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/permissions/channel-access', () => ({ canAccessChannelContent: mockCanAccess }));
vi.mock('@/app/api/v1/dm/_lib', () => ({ isDmParticipant: vi.fn().mockReturnValue(true) }));
import { POST } from '../route';
function ctx() { return { params: Promise.resolve({ channelId: 'ch-1' }) }; }

describe('POST /api/v1/channels/:channelId/read', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'STUDENT' } });
    mockCanAccess.mockResolvedValue(true);
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'cls-1', isPrivate: false, type: 'TEXT', name: 'general' });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ userId: 'u-1', classId: 'cls-1', role: 'STUDENT' });
    mockPrisma.message.findFirst.mockResolvedValue({ id: 'm-5' });
    mockPrisma.channelReadState.upsert.mockResolvedValue({});
    mockPrisma.notification.updateMany.mockResolvedValue({ count: 0 });
  });

  it('기본: lastReadMessageId 설정 (읽음)', async () => {
    const req = new Request('http://localhost/api/v1/channels/ch-1/read', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ messageId: 'm-5' }) });
    const res = await POST(req, ctx());
    expect(res.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(mockPrisma.channelReadState.upsert.mock.calls[0]![0]!.update.lastReadMessageId).toBe('m-5');
  });

  it('채널 읽음 시 인라인 멘션 알림도 isRead=true (USER/GROUP_MENTION만, THREAD_REPLY 제외)', async () => {
    const req = new Request('http://localhost/api/v1/channels/ch-1/read', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ messageId: 'm-5' }) });
    const res = await POST(req, ctx());
    expect(res.status).toBe(200);
    expect(mockPrisma.notification.updateMany).toHaveBeenCalledTimes(1);
    const arg = mockPrisma.notification.updateMany.mock.calls[0]![0]! as {
      where: { userId: string; channelId: string; type: { in: string[] }; isRead: boolean };
      data: { isRead: boolean };
    };
    expect(arg.where.userId).toBe('u-1');
    expect(arg.where.channelId).toBe('ch-1');
    expect(arg.where.type.in).toEqual(['USER_MENTION', 'GROUP_MENTION']);
    expect(arg.where.type.in).not.toContain('THREAD_REPLY');
    expect(arg.where.isRead).toBe(false);
    expect(arg.data.isRead).toBe(true);
  });
});
