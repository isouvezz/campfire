import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/socket-emitter', () => ({ getEmitter: vi.fn(async () => ({ to: () => ({ emit: vi.fn() }) })) }));
vi.mock('@/lib/prisma', () => ({ prisma: { poll: { findUnique: vi.fn(), update: vi.fn() }, enrollment: { findUnique: vi.fn() } } }));
vi.mock('@campfire/shared', async () => {
  const actual = await vi.importActual<typeof import('@campfire/shared')>('@campfire/shared');
  return { ...actual, isManagementRole: () => false };
});
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const ctx = { params: Promise.resolve({ pollId: 'p1' }) };
const r = () => new NextRequest('http://localhost/close', { method: 'POST' });
const base = { id: 'p1', createdById: 'creator', closedAt: null, messageId: 'm1',
  message: { channelId: 'ch1', channel: { classId: 'cls1' } },
  options: [{ id: 'o1', text: 'A', position: 0, votes: [] }] };

describe('POST close', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.poll.findUnique).mockResolvedValue(base as never);
    vi.mocked(prisma.poll.update).mockResolvedValue({ ...base, closedAt: new Date() } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
  });
  it('401 미인증', async () => { vi.mocked(auth).mockResolvedValue(null as never); expect((await POST(r(), ctx)).status).toBe(401); });
  it('403 작성자/매니저 아님', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'other', role: 'USER' } } as never);
    expect((await POST(r(), ctx)).status).toBe(403);
  });
  it('200 작성자가 종료', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'creator', role: 'USER' } } as never);
    expect((await POST(r(), ctx)).status).toBe(200);
    expect(prisma.poll.update).toHaveBeenCalled();
  });
});
