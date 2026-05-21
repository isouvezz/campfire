import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { PATCH, DELETE } from './route';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    enrollment: { findUnique: vi.fn() },
    channelCategory: { findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    channel: { aggregate: vi.fn(), updateMany: vi.fn(), findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}));
vi.mock('@campfire/shared', async () => {
  const actual = await vi.importActual<typeof import('@campfire/shared')>('@campfire/shared');
  return { ...actual, isManagementRole: vi.fn(() => true) };
});

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const ctx = { params: Promise.resolve({ id: 'cat-1' }) };

describe('PATCH /channel-categories/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: unknown) => {
      if (typeof fn === 'function') return (fn as (tx: typeof prisma) => Promise<unknown>)(prisma);
      return [];
    });
  });

  function req(body: unknown): NextRequest {
    return new NextRequest('http://localhost/patch', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it('401 unauth', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await PATCH(req({ name: 'New' }), ctx);
    expect(res.status).toBe(401);
  });

  it('404 not found', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue(null);
    const res = await PATCH(req({ name: 'New' }), ctx);
    expect(res.status).toBe(404);
  });

  it('403 when not enrolled in class', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue({
      id: 'cat-1', classId: 'cls-1', name: 'Old',
    } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(null);
    const res = await PATCH(req({ name: 'New' }), ctx);
    expect(res.status).toBe(403);
  });

  it('updates name', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue({
      id: 'cat-1', classId: 'cls-1', name: 'Old',
    } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(prisma.channelCategory.update).mockResolvedValue({ id: 'cat-1', name: 'New' } as never);

    const res = await PATCH(req({ name: 'New' }), ctx);
    expect(res.status).toBe(200);
  });

  it('updates position', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue({
      id: 'cat-1', classId: 'cls-1', name: 'X',
    } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(prisma.channelCategory.update).mockResolvedValue({ id: 'cat-1', position: 5.5 } as never);

    const res = await PATCH(req({ position: 5.5 }), ctx);
    expect(res.status).toBe(200);
  });

  it('returns 409 on duplicate name', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue({
      id: 'cat-1', classId: 'cls-1', name: 'Old',
    } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    const { Prisma } = await import('@prisma/client');
    const dup = new Prisma.PrismaClientKnownRequestError('Dup', { code: 'P2002', clientVersion: '6' });
    vi.mocked(prisma.channelCategory.update).mockRejectedValueOnce(dup);

    const res = await PATCH(req({ name: 'Other' }), ctx);
    expect(res.status).toBe(409);
  });
});

describe('DELETE /channel-categories/[id]', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.$transaction).mockImplementation(async (fn: unknown) => {
      if (typeof fn === 'function') return (fn as (tx: typeof prisma) => Promise<unknown>)(prisma);
      return [];
    });
  });

  it('401 unauth', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await DELETE(new NextRequest('http://localhost/del', { method: 'DELETE' }), ctx);
    expect(res.status).toBe(401);
  });

  it('deletes + reassigns channels to null + recomputes position', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.channelCategory.findUnique).mockResolvedValue({
      id: 'cat-1', classId: 'cls-1', name: 'Old',
    } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(prisma.channel.aggregate).mockResolvedValue({ _max: { position: 5 } } as never);
    vi.mocked(prisma.channel.findMany).mockResolvedValue([
      { id: 'ch-1', position: 0 },
      { id: 'ch-2', position: 1 },
    ] as never);
    vi.mocked(prisma.channel.updateMany).mockResolvedValue({ count: 2 } as never);
    vi.mocked(prisma.channelCategory.delete).mockResolvedValue({ id: 'cat-1' } as never);

    const res = await DELETE(new NextRequest('http://localhost/del', { method: 'DELETE' }), ctx);
    expect(res.status).toBe(200);
    expect(prisma.channelCategory.delete).toHaveBeenCalledWith({ where: { id: 'cat-1' } });
  });
});
