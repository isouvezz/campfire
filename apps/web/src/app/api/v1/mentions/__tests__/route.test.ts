import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    notification: { findMany: vi.fn() },
    group: { findMany: vi.fn() },
  },
}));
vi.mock('@/lib/permissions/accessible-channels', () => ({ getAccessibleChannelIds: vi.fn() }));
vi.mock('@/lib/blocks', () => ({ getBlockedUserIds: vi.fn() }));

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { getAccessibleChannelIds } from '@/lib/permissions/accessible-channels';
import { getBlockedUserIds } from '@/lib/blocks';
import { GET } from '../route';

// 시드: 두 클래스에 걸친 USER_MENTION 알림. cls-Y가 더 신선한 멘션 다수, cls-X는 오래된 1건.
// 전역 take:limit이면 cls-X가 cap에 밀려 영영 안 보였다(M4). classId 스코프면 보여야 한다.
type Notif = {
  id: string;
  isRead: boolean;
  createdAt: Date;
  channelId: string;
  classId: string;
};

function seed(): Notif[] {
  const arr: Notif[] = [];
  // cls-Y: 60건(전부 cls-X보다 신선) — limit(50)보다 많음.
  for (let i = 0; i < 60; i++) {
    arr.push({
      id: `y${i}`, isRead: false,
      createdAt: new Date(2026, 5, 9, 12, 0, i), // 더 신선
      channelId: 'chY', classId: 'cls-Y',
    });
  }
  // cls-X: 1건(오래됨).
  arr.push({
    id: 'x0', isRead: false,
    createdAt: new Date(2026, 0, 1, 0, 0, 0), // 가장 오래됨
    channelId: 'chX', classId: 'cls-X',
  });
  return arr;
}

const ALL = seed();

// findMany 모사: where.message.channel.classId(선택) + channelId in accessible로 거르고,
// createdAt desc 정렬 후 take 적용 — 라우트가 보낸 where/take를 충실히 반영.
function mockFindMany(args: {
  where: { message: { channelId: { in: string[] }; channel?: { classId?: string } } };
  take: number;
}) {
  const accessible = args.where.message.channelId.in;
  const classId = args.where.message.channel?.classId;
  const filtered = ALL.filter(
    (n) => accessible.includes(n.channelId) && (classId ? n.classId === classId : true),
  )
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, args.take);
  return filtered.map((n) => ({
    id: n.id,
    isRead: n.isRead,
    message: {
      id: `msg-${n.id}`,
      content: 'hi',
      mentions: [],
      deletedAt: null,
      threadId: null,
      createdAt: n.createdAt,
      user: { id: 'author', name: 'A', avatarUrl: null },
      channel: { id: n.channelId, name: n.channelId, classId: n.classId, type: 'TEXT' },
    },
  }));
}

const req = (qs: string) =>
  new NextRequest(`http://localhost/api/v1/mentions${qs}`) as never;

describe('GET /api/v1/mentions — classId 서버 스코프 (M4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(getAccessibleChannelIds).mockResolvedValue(['chX', 'chY']);
    vi.mocked(getBlockedUserIds).mockResolvedValue([]);
    // USER_MENTION만 시드, GROUP_MENTION은 빈 배열.
    vi.mocked(prisma.notification.findMany).mockImplementation((async (a: {
      where: { type: string; message: { channelId: { in: string[] }; channel?: { classId?: string } } };
      take: number;
    }) => (a.where.type === 'USER_MENTION' ? mockFindMany(a) : [])) as never);
    vi.mocked(prisma.group.findMany).mockResolvedValue([] as never);
  });

  it('classId=cls-X: 타클래스(cls-Y) 신선 멘션 ≥limit개여도 현재 클래스 멘션이 보인다', async () => {
    const res = await GET(req('?limit=50&classId=cls-X'));
    expect(res.status).toBe(200);
    const body = await res.json();
    // cls-X 1건만, 그것도 누락 없이 포함.
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ classId: 'cls-X' });
    expect(body.data.every((m: { classId: string }) => m.classId === 'cls-X')).toBe(true);
  });

  it('classId 없으면 전 클래스 통합(하위호환) — cls-Y가 cap을 채워 cls-X는 밀린다', async () => {
    const res = await GET(req('?limit=50'));
    const body = await res.json();
    // take:limit이 전역 적용 → 신선한 cls-Y 50건만, cls-X(가장 오래됨)는 밀림(=종전 M4 버그 동작).
    expect(body.data).toHaveLength(50);
    expect(body.data.every((m: { classId: string }) => m.classId === 'cls-Y')).toBe(true);
  });

  it('classId가 query where에 channel.classId로 전달된다', async () => {
    await GET(req('?limit=50&classId=cls-X'));
    const call = vi.mocked(prisma.notification.findMany).mock.calls.find(
      (c) => (c[0] as { where: { type: string } }).where.type === 'USER_MENTION',
    );
    expect((call![0] as { where: { message: { channel: { classId: string } } } }).where.message.channel.classId).toBe('cls-X');
  });
});
