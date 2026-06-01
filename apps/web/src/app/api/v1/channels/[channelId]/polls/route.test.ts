import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/socket-emitter', () => ({ getEmitter: vi.fn(async () => ({ to: () => ({ emit: vi.fn() }) })) }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    channel: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    poll: { findUnique: vi.fn().mockResolvedValue(null) },
    $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn({
      message: { create: vi.fn(async () => ({ id: 'm1', channelId: 'ch1', createdAt: new Date() })) },
      poll: { create: vi.fn(async () => ({ id: 'p1' })) },
      pollOption: { createMany: vi.fn() },
    })),
  },
}));
vi.mock('@campfire/shared', async () => {
  const actual = await vi.importActual<typeof import('@campfire/shared')>('@campfire/shared');
  return { ...actual, canAccessChannelContent: vi.fn(async () => true) };
});

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const ctx = { params: Promise.resolve({ channelId: 'ch1' }) };
function req(body: unknown) {
  return new NextRequest('http://localhost/polls', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

describe('POST polls', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.channel.findUnique).mockResolvedValue({ classId: 'cls1', type: 'TEXT', isPrivate: false } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
  });

  it('401 미인증', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect((await POST(req({ question: 'Q', options: ['a', 'b'] }), ctx)).status).toBe(401);
  });
  it('400 옵션 2개 미만', async () => {
    expect((await POST(req({ question: 'Q', options: ['a'] }), ctx)).status).toBe(400);
  });
  it('400 질문 빈값', async () => {
    expect((await POST(req({ question: '  ', options: ['a', 'b'] }), ctx)).status).toBe(400);
  });
  it('201 생성', async () => {
    const res = await POST(req({ question: 'Q', options: ['a', 'b'] }), ctx);
    expect(res.status).toBe(201);
  });
});
