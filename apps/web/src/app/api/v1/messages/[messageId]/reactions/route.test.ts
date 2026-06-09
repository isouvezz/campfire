import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    message: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    reaction: { findMany: vi.fn() },
  },
}));
vi.mock('@/lib/permissions/channel-access', () => ({ canAccessChannelContent: vi.fn().mockResolvedValue(true) }));
vi.mock('@/app/api/v1/dm/_lib', () => ({ isDmParticipant: vi.fn().mockReturnValue(true) }));

import { GET } from './route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const asMock = (f: unknown) => f as ReturnType<typeof vi.fn>;
function ctx() { return { params: Promise.resolve({ messageId: 'm1' }) }; }

beforeEach(() => {
  vi.clearAllMocks();
  asMock(auth).mockResolvedValue({ user: { id: 'me', role: 'STUDENT' } });
  asMock(prisma.message.findUnique).mockResolvedValue({
    id: 'm1', channelId: 'ch1',
    channel: { classId: 'cls1', type: 'TEXT', name: 'general', isPrivate: false, allowManagerBypass: true },
  });
  asMock(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' });
});

describe('GET /api/v1/messages/:id/reactions — 이모지 달린 순서 고정', () => {
  it('reaction.findMany를 orderBy createdAt asc로 조회(토글 시 순서 흔들림 방지)', async () => {
    asMock(prisma.reaction.findMany).mockResolvedValue([]);
    await GET(new Request('http://localhost'), ctx());
    const arg = asMock(prisma.reaction.findMany).mock.calls[0]![0];
    expect(arg.orderBy).toEqual({ createdAt: 'asc' });
  });

  it('이모지 그룹 순서 = 첫 등장(가장 먼저 달린) 순서 보존', async () => {
    // createdAt asc로 정렬돼 들어온다고 가정: 👍(먼저) → ❤️ → 👍(내가, 나중)
    asMock(prisma.reaction.findMany).mockResolvedValue([
      { emoji: '👍', userId: 'u2', user: { name: 'A' } },
      { emoji: '❤️', userId: 'u3', user: { name: 'B' } },
      { emoji: '👍', userId: 'me', user: { name: '나' } },
    ]);
    const res = await GET(new Request('http://localhost'), ctx());
    const json = await res.json();
    expect(json.data.map((r: { emoji: string }) => r.emoji)).toEqual(['👍', '❤️']);
    expect(json.data[0]).toMatchObject({ emoji: '👍', count: 2, reacted: true });
    expect(json.data[1]).toMatchObject({ emoji: '❤️', count: 1, reacted: false });
  });
});
