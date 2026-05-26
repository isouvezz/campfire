import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from './route';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => {
  const prisma = {
    enrollment: { findUnique: vi.fn() },
    channelCategory: { findMany: vi.fn(), create: vi.fn(), aggregate: vi.fn() },
    $transaction: vi.fn((fn: (tx: unknown) => unknown) => fn(prisma)),
  };
  return { prisma };
});
vi.mock('@campfire/shared', async () => {
  const actual = await vi.importActual<typeof import('@campfire/shared')>('@campfire/shared');
  return { ...actual, isManagementRole: vi.fn() };
});

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { isManagementRole } from '@campfire/shared';

const ctx = { params: Promise.resolve({ classId: 'cls-1' }) };

describe('GET /channel-categories', () => {
  beforeEach(() => vi.clearAllMocks());

  it('returns 401 unauth', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET(new NextRequest('http://localhost/channel-categories'), ctx);
    expect(res.status).toBe(401);
  });

  it('returns 403 not enrolled', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(null);
    const res = await GET(new NextRequest('http://localhost/channel-categories'), ctx);
    expect(res.status).toBe(403);
  });

  it('returns categories sorted by position', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(prisma.channelCategory.findMany).mockResolvedValue([
      { id: 'c-1', name: 'Week 1', position: 0 },
      { id: 'c-2', name: 'Week 2', position: 1 },
    ] as never);
    const res = await GET(new NextRequest('http://localhost/channel-categories'), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.categories).toHaveLength(2);
    const call = vi.mocked(prisma.channelCategory.findMany).mock.calls[0]![0];
    expect((call as { orderBy: { position: string } }).orderBy.position).toBe('asc');
  });
});

describe('POST /channel-categories', () => {
  beforeEach(() => vi.clearAllMocks());

  function makeReq(body: unknown): NextRequest {
    return new NextRequest('http://localhost/channel-categories', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it('returns 401 unauth', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await POST(makeReq({ name: 'foo' }), ctx);
    expect(res.status).toBe(401);
  });

  it('returns 403 not management role', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(isManagementRole).mockReturnValue(false);
    const res = await POST(makeReq({ name: 'foo' }), ctx);
    expect(res.status).toBe(403);
  });

  it('returns 400 when name missing or invalid length', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(isManagementRole).mockReturnValue(true);
    expect((await POST(makeReq({}), ctx)).status).toBe(400);
    expect((await POST(makeReq({ name: '' }), ctx)).status).toBe(400);
    expect((await POST(makeReq({ name: 'x'.repeat(51) }), ctx)).status).toBe(400);
  });

  it('creates with auto position (max + 1)', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(isManagementRole).mockReturnValue(true);
    vi.mocked(prisma.channelCategory.aggregate).mockResolvedValue({ _max: { position: 2 } } as never);
    vi.mocked(prisma.channelCategory.create).mockResolvedValue({
      id: 'c-new', name: 'Week 3', position: 3,
    } as never);

    const res = await POST(makeReq({ name: 'Week 3' }), ctx);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.category.position).toBe(3);
  });

  it('returns 409 on duplicate name (P2002)', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u-1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(isManagementRole).mockReturnValue(true);
    vi.mocked(prisma.channelCategory.aggregate).mockResolvedValue({ _max: { position: 0 } } as never);
    const { Prisma } = await import('@prisma/client');
    const dup = new Prisma.PrismaClientKnownRequestError('Duplicate', {
      code: 'P2002', clientVersion: '6.19.3',
    });
    vi.mocked(prisma.channelCategory.create).mockRejectedValueOnce(dup);

    const res = await POST(makeReq({ name: 'Week 1' }), ctx);
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.error.code).toBe('CONFLICT');
  });
});
