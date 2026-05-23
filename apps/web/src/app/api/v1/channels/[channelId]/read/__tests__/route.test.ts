import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma, mockCanAccess } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    channel: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    message: { findFirst: vi.fn(), findUnique: vi.fn() },
    channelReadState: { upsert: vi.fn() },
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
  });

  it('기본: lastReadMessageId 설정 (읽음)', async () => {
    const req = new Request('http://localhost/api/v1/channels/ch-1/read', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ messageId: 'm-5' }) });
    const res = await POST(req, ctx());
    expect(res.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    expect(mockPrisma.channelReadState.upsert.mock.calls[0]![0]!.update.lastReadMessageId).toBe('m-5');
  });

  it('unread:true면 lastReadAt을 대상 메시지 직전(−1ms)으로 설정', async () => {
    mockPrisma.message.findUnique.mockResolvedValue({ createdAt: new Date('2026-05-23T00:00:00.500Z') });
    const req = new Request('http://localhost/api/v1/channels/ch-1/read', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ messageId: 'm-5', unread: true }) });
    const res = await POST(req, ctx());
    expect(res.status).toBe(200);
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const arg = mockPrisma.channelReadState.upsert.mock.calls[0]![0]!;
    expect((arg.update.lastReadAt as Date).getTime()).toBe(new Date('2026-05-23T00:00:00.500Z').getTime() - 1);
    expect(arg.update.lastReadMessageId).toBeNull();
  });
});
