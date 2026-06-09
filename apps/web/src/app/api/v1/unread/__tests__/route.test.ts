import { describe, it, expect, vi, beforeEach } from 'vitest';

const SINCE = new Date('2026-01-01T00:00:00.000Z');

const { mockAuth, mockPrisma, mockCanAccess, mockResolveSince } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findMany: vi.fn() },
    channel: { findMany: vi.fn() },
    channelReadState: { findMany: vi.fn() },
    channelMember: { findMany: vi.fn() },
    message: { count: vi.fn() },
    notification: { count: vi.fn() },
  },
  mockCanAccess: vi.fn(),
  mockResolveSince: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/permissions/channel-access', () => ({ canAccessChannelContent: mockCanAccess }));
vi.mock('@/lib/unread-baseline', () => ({ resolveUnreadSince: mockResolveSince }));

import { GET } from '../route';

describe('GET /api/v1/unread', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'STUDENT' } });
    mockCanAccess.mockResolvedValue(true);
    mockResolveSince.mockReturnValue(SINCE);
    mockPrisma.enrollment.findMany.mockResolvedValue([
      { classId: 'cls-1', role: 'STUDENT', enrolledAt: new Date('2025-01-01') },
    ]);
    mockPrisma.channelReadState.findMany.mockResolvedValue([]);
    mockPrisma.channelMember.findMany.mockResolvedValue([]);
    mockPrisma.message.count.mockResolvedValue(3);
    mockPrisma.notification.count.mockResolvedValue(2);
  });

  it('일반 채널 mentionCount는 isRead=false 알림만 — createdAt>since와 AND', async () => {
    // 일반 채널 1개(c1), DM 없음.
    mockPrisma.channel.findMany.mockImplementation(async (args: { where: { type?: unknown } }) => {
      // 첫 호출: enrollment 채널 후보. 둘째 호출: DM 조회.
      const w = args.where as { type?: { notIn?: string[] } | string };
      if (typeof w.type === 'object' && 'notIn' in (w.type as object)) {
        return [{ id: 'c1', isPrivate: false, allowManagerBypass: false, classId: 'cls-1' }];
      }
      return []; // DM 없음
    });

    const res = await GET();
    const json = await res.json();
    expect(json.data).toEqual([
      { channelId: 'c1', hasUnread: true, mentionCount: 2, classId: 'cls-1' },
    ]);

    // 멘션 카운트 where: isRead=false + createdAt>since 게이트 둘 다.
    const arg = mockPrisma.notification.count.mock.calls[0]![0]! as {
      where: {
        type: { in: string[] };
        isRead: boolean;
        message: { deletedAt: null; createdAt?: { gt: Date } };
      };
    };
    expect(arg.where.isRead).toBe(false);
    expect(arg.where.type.in).toEqual(['GROUP_MENTION', 'USER_MENTION']);
    expect(arg.where.message.createdAt).toEqual({ gt: SINCE });
  });

  it('DM 채널 mentionCount는 메시지 전수(msgCount) — notification.count 미사용, isRead 무관', async () => {
    mockPrisma.channel.findMany.mockImplementation(async (args: { where: { type?: unknown } }) => {
      const w = args.where as { type?: { notIn?: string[] } | string };
      if (typeof w.type === 'object' && 'notIn' in (w.type as object)) {
        return []; // 일반 채널 없음
      }
      return [{ id: 'dm1' }]; // DM 1개
    });

    const res = await GET();
    const json = await res.json();
    expect(json.data).toEqual([
      { channelId: 'dm1', hasUnread: true, mentionCount: 3, classId: null },
    ]);
    // DM 분기는 notification.count를 호출하지 않는다(메시지 전수가 카운트).
    expect(mockPrisma.notification.count).not.toHaveBeenCalled();
  });
});
