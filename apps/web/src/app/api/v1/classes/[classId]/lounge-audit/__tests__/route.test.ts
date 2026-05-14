import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    enrollment: { findUnique: vi.fn() },
  },
}));
vi.mock('@campfire/shared', () => ({
  canUseLoungePowerTools: vi.fn(),
}));
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }));

import { POST } from '../route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { canUseLoungePowerTools } from '@campfire/shared';
import { logAudit } from '@/lib/audit';

const makeParams = (classId: string) => ({ params: Promise.resolve({ classId }) });

describe('POST /api/v1/classes/[classId]/lounge-audit', () => {
  beforeEach(() => vi.clearAllMocks());

  it('미인증 — 401', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const req = new NextRequest('http://t', {
      method: 'POST',
      body: JSON.stringify({ action: 'LOUNGE_MEGAPHONE_ON' }),
    });
    const res = await POST(req, makeParams('class1'));
    expect(res.status).toBe(401);
  });

  it('학생(STUDENT) role — 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'student1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(canUseLoungePowerTools).mockReturnValue(false);
    const req = new NextRequest('http://t', {
      method: 'POST',
      body: JSON.stringify({ action: 'LOUNGE_MEGAPHONE_ON' }),
    });
    const res = await POST(req, makeParams('class1'));
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error.code).toBe('FORBIDDEN');
  });

  it('알 수 없는 action — 400', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'inst1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(canUseLoungePowerTools).mockReturnValue(true);
    const req = new NextRequest('http://t', {
      method: 'POST',
      body: JSON.stringify({ action: 'UNKNOWN_ACTION' }),
    });
    const res = await POST(req, makeParams('class1'));
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe('VALIDATION_ERROR');
  });

  it('권한자 + 유효 action — 200', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'inst1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    vi.mocked(canUseLoungePowerTools).mockReturnValue(true);
    vi.mocked(logAudit).mockResolvedValue(undefined);
    const req = new NextRequest('http://t', {
      method: 'POST',
      body: JSON.stringify({
        action: 'LOUNGE_AREA_LISTEN_START',
        metadata: { box: { minX: 0, maxX: 100, minY: 0, maxY: 100 }, participantCount: 3 },
      }),
    });
    const res = await POST(req, makeParams('class1'));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.ok).toBe(true);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'inst1',
        action: 'LOUNGE_AREA_LISTEN_START',
        target: 'class1',
      }),
    );
  });
});
