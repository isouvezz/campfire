import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { user: { update: vi.fn() } } }));

import { PUT } from '../route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

describe('PUT /api/v1/users/me/lounge-profile', () => {
  beforeEach(() => vi.clearAllMocks());

  it('미인증 401', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const req = new NextRequest('http://t', { method: 'PUT', body: '{}' });
    const res = await PUT(req);
    expect(res.status).toBe(401);
  });

  it('잘못된 character id 400', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1' } } as never);
    const req = new NextRequest('http://t', { method: 'PUT', body: JSON.stringify({ loungeCharacter: 'char-99', loungeColorHue: 0 }) });
    const res = await PUT(req);
    expect(res.status).toBe(400);
  });

  it('hue 범위 외 400', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1' } } as never);
    const req = new NextRequest('http://t', { method: 'PUT', body: JSON.stringify({ loungeCharacter: 'doux', loungeColorHue: 400 }) });
    const res = await PUT(req);
    expect(res.status).toBe(400);
  });

  it('정상 200 — User update 호출', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1' } } as never);
    vi.mocked(prisma.user.update).mockResolvedValue({} as never);
    const req = new NextRequest('http://t', { method: 'PUT', body: JSON.stringify({ loungeCharacter: 'doux', loungeColorHue: 180 }) });
    const res = await PUT(req);
    expect(res.status).toBe(200);
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { loungeCharacter: 'doux', loungeColorHue: 180 },
    });
  });
});
