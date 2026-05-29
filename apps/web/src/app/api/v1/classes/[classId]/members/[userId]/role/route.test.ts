import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { PATCH } from './route';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { enrollment: { findUnique: vi.fn(), update: vi.fn() } },
}));

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const ctx = (userId = 'target-1') => ({
  params: Promise.resolve({ classId: 'cls-1', userId }),
});

function makeReq(body: unknown): NextRequest {
  return new NextRequest('http://localhost/role', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('PATCH members/[userId]/role', () => {
  beforeEach(() => vi.clearAllMocks());

  it('401 미인증', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect((await PATCH(makeReq({ role: 'MENTOR' }), ctx())).status).toBe(401);
  });

  it('400 유효하지 않은 역할', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin-1', role: 'ADMIN' } } as never);
    expect((await PATCH(makeReq({ role: 'KING' }), ctx())).status).toBe(400);
  });

  it('404 대상 없음', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin-1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(null);
    expect((await PATCH(makeReq({ role: 'MENTOR' }), ctx())).status).toBe(404);
  });

  it('ADMIN은 매니저로 승격 가능 (200)', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin-1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(prisma.enrollment.update).mockResolvedValue({ role: 'MANAGER' } as never);
    const res = await PATCH(makeReq({ role: 'MANAGER' }), ctx());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.enrollment.role).toBe('MANAGER');
  });

  it('매니저가 매니저로 승격 시도 → 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'mgr-1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique)
      .mockResolvedValueOnce({ role: 'STUDENT' } as never) // target
      .mockResolvedValueOnce({ role: 'MANAGER' } as never); // actor
    expect((await PATCH(makeReq({ role: 'MANAGER' }), ctx())).status).toBe(403);
  });

  it('매니저가 멘토로 변경 → 200', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'mgr-1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique)
      .mockResolvedValueOnce({ role: 'STUDENT' } as never) // target
      .mockResolvedValueOnce({ role: 'MANAGER' } as never); // actor
    vi.mocked(prisma.enrollment.update).mockResolvedValue({ role: 'MENTOR' } as never);
    expect((await PATCH(makeReq({ role: 'MENTOR' }), ctx())).status).toBe(200);
  });

  it('매니저가 강사로 변경 → 200', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'mgr-1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique)
      .mockResolvedValueOnce({ role: 'STUDENT' } as never) // target
      .mockResolvedValueOnce({ role: 'MANAGER' } as never); // actor
    vi.mocked(prisma.enrollment.update).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    expect((await PATCH(makeReq({ role: 'INSTRUCTOR' }), ctx())).status).toBe(200);
  });

  it('매니저가 다른 매니저를 변경 시도 → 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'mgr-1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique)
      .mockResolvedValueOnce({ role: 'MANAGER' } as never) // target
      .mockResolvedValueOnce({ role: 'MANAGER' } as never); // actor
    expect((await PATCH(makeReq({ role: 'STUDENT' }), ctx())).status).toBe(403);
  });

  it('수강 안 한 비-admin은 권한 없음 → 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'rando-1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique)
      .mockResolvedValueOnce({ role: 'STUDENT' } as never) // target
      .mockResolvedValueOnce(null); // actor (미수강)
    expect((await PATCH(makeReq({ role: 'MENTOR' }), ctx())).status).toBe(403);
  });

  it('자기 자신 변경 → 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'self-1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    expect((await PATCH(makeReq({ role: 'MENTOR' }), ctx('self-1'))).status).toBe(403);
  });
});
