import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/socket-emitter', () => ({ getEmitter: vi.fn(async () => ({ to: () => ({ emit: vi.fn() }) })) }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    poll: { findUnique: vi.fn() },
    pollVote: { upsert: vi.fn() },
    enrollment: { findUnique: vi.fn() },
  },
}));
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const ctx = { params: Promise.resolve({ pollId: 'p1' }) };
function req(body: unknown) {
  return new NextRequest('http://localhost/vote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}
const pollOpen = {
  id: 'p1', closedAt: null, question: 'Q', createdById: 'c', messageId: 'm1',
  message: { channelId: 'ch1', channel: { classId: 'cls1' } },
  options: [{ id: 'o1', text: 'A', position: 0, votes: [] }, { id: 'o2', text: 'B', position: 1, votes: [] }],
};

describe('POST vote', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(prisma.poll.findUnique).mockResolvedValue(pollOpen as never);
  });
  it('401 미인증', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect((await POST(req({ optionId: 'o1' }), ctx)).status).toBe(401);
  });
  it('404 폴 없음', async () => {
    vi.mocked(prisma.poll.findUnique).mockResolvedValue(null);
    expect((await POST(req({ optionId: 'o1' }), ctx)).status).toBe(404);
  });
  it('409 종료된 폴', async () => {
    vi.mocked(prisma.poll.findUnique).mockResolvedValue({ ...pollOpen, closedAt: new Date() } as never);
    expect((await POST(req({ optionId: 'o1' }), ctx)).status).toBe(409);
  });
  it('400 폴에 없는 옵션', async () => {
    expect((await POST(req({ optionId: 'nope' }), ctx)).status).toBe(400);
  });
  it('200 투표 → upsert 호출', async () => {
    const res = await POST(req({ optionId: 'o1' }), ctx);
    expect(res.status).toBe(200);
    expect(prisma.pollVote.upsert).toHaveBeenCalled();
  });
});
