import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    enrollment: { findUnique: vi.fn() },
    loungePosition: { upsert: vi.fn() },
  },
}));

import { POST } from '../route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const makeParams = (classId: string) => ({ params: Promise.resolve({ classId }) });
const makeReq = (body: unknown) =>
  new NextRequest('http://t', { method: 'POST', body: JSON.stringify(body) });

describe('POST /api/v1/classes/[classId]/lounge-position', () => {
  beforeEach(() => vi.clearAllMocks());

  it('미인증 — 401', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await POST(makeReq({ x: 10, y: 20 }), makeParams('c1'));
    expect(res.status).toBe(401);
  });

  it('enrollment 없으면 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(null);
    const res = await POST(makeReq({ x: 10, y: 20 }), makeParams('c1'));
    expect(res.status).toBe(403);
    expect(prisma.loungePosition.upsert).not.toHaveBeenCalled();
  });

  it('좌표 NaN — 400', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    const res = await POST(makeReq({ x: 'oops', y: 20 }), makeParams('c1'));
    expect(res.status).toBe(400);
    expect(prisma.loungePosition.upsert).not.toHaveBeenCalled();
  });

  it('좌표 누락 — 400', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    const res = await POST(makeReq({}), makeParams('c1'));
    expect(res.status).toBe(400);
  });

  it('kind=SPAWN, SAMPLE 둘 다 별개 upsert', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(prisma.loungePosition.upsert).mockResolvedValue({} as never);

    const r1 = await POST(makeReq({ x: 100, y: 200, kind: 'SPAWN' }), makeParams('c1'));
    const r2 = await POST(makeReq({ x: 150, y: 250, kind: 'SAMPLE' }), makeParams('c1'));

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(prisma.loungePosition.upsert).toHaveBeenCalledTimes(2);
    expect(prisma.loungePosition.upsert).toHaveBeenNthCalledWith(1, {
      where: { userId_classId_kind: { userId: 'u1', classId: 'c1', kind: 'SPAWN' } },
      create: { userId: 'u1', classId: 'c1', kind: 'SPAWN', x: 100, y: 200 },
      update: { x: 100, y: 200, capturedAt: expect.any(Date) },
    });
    expect(prisma.loungePosition.upsert).toHaveBeenNthCalledWith(2, {
      where: { userId_classId_kind: { userId: 'u1', classId: 'c1', kind: 'SAMPLE' } },
      create: { userId: 'u1', classId: 'c1', kind: 'SAMPLE', x: 150, y: 250 },
      update: { x: 150, y: 250, capturedAt: expect.any(Date) },
    });
  });

  it('재호출 시 update payload에 capturedAt 갱신됨', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(prisma.loungePosition.upsert).mockResolvedValue({} as never);

    await POST(makeReq({ x: 50, y: 60, kind: 'SAMPLE' }), makeParams('c1'));
    await POST(makeReq({ x: 51, y: 61, kind: 'SAMPLE' }), makeParams('c1'));

    expect(prisma.loungePosition.upsert).toHaveBeenCalledTimes(2);
    const secondCall = vi.mocked(prisma.loungePosition.upsert).mock.calls[1]?.[0];
    expect(secondCall).toBeDefined();
    expect(secondCall!.update).toMatchObject({ x: 51, y: 61 });
    expect((secondCall!.update as { capturedAt: Date }).capturedAt).toBeInstanceOf(Date);
  });

  it('좌표는 Math.round 적용', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(prisma.loungePosition.upsert).mockResolvedValue({} as never);

    await POST(makeReq({ x: 99.7, y: 100.3 }), makeParams('c1'));

    expect(prisma.loungePosition.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: expect.objectContaining({ x: 100, y: 100 }),
        update: expect.objectContaining({ x: 100, y: 100 }),
      }),
    );
  });

  it('ADMIN은 enrollment 없어도 200', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.loungePosition.upsert).mockResolvedValue({} as never);

    const res = await POST(makeReq({ x: 10, y: 20 }), makeParams('c1'));
    expect(res.status).toBe(200);
    expect(prisma.enrollment.findUnique).not.toHaveBeenCalled();
    expect(prisma.loungePosition.upsert).toHaveBeenCalled();
  });

  it('kind 미지정 시 default SAMPLE', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(prisma.loungePosition.upsert).mockResolvedValue({} as never);

    await POST(makeReq({ x: 10, y: 20 }), makeParams('c1'));

    expect(prisma.loungePosition.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId_classId_kind: { userId: 'u1', classId: 'c1', kind: 'SAMPLE' } },
      }),
    );
  });
});
