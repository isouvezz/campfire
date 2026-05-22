import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    class: { findMany: vi.fn() },
    channel: { findMany: vi.fn() },
  },
}));

import { GET } from './route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

beforeEach(() => vi.clearAllMocks());

describe('GET /loadtest/targets', () => {
  it('kind=CLASSROOM → loadtest-* class 목록', async () => {
    (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { role: 'ADMIN' } });
    (prisma.class.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 'loadtest-1', name: '부하테스트 룸 1' },
      { id: 'loadtest-2', name: '부하테스트 룸 2' },
    ]);
    const url = new URL('http://x/api?kind=CLASSROOM');
    const res = await GET({ nextUrl: url } as never);
    const data = await res.json();
    expect(data.targets).toHaveLength(2);
    expect(data.targets[0].id).toBe('loadtest-1');
  });

  it('kind=VOICE → voice-loadtest-* channel 목록', async () => {
    (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { role: 'ADMIN' } });
    (prisma.channel.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 'voice-loadtest-1', name: '부하테스트 음성 1' },
    ]);
    const url = new URL('http://x/api?kind=VOICE');
    const res = await GET({ nextUrl: url } as never);
    const data = await res.json();
    expect(data.targets[0].id).toBe('voice-loadtest-1');
  });

  it('kind 이상 → 400', async () => {
    (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { role: 'ADMIN' } });
    const url = new URL('http://x/api?kind=XYZ');
    const res = await GET({ nextUrl: url } as never);
    expect(res.status).toBe(400);
  });
});
