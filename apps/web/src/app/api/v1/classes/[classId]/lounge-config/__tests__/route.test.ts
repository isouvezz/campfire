import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    enrollment: { findUnique: vi.fn() },
    class: { update: vi.fn() },
  },
}));

import { PUT } from '../route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

describe('PUT /api/v1/classes/[classId]/lounge-config', () => {
  beforeEach(() => vi.clearAllMocks());

  it('미인증 401', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const req = new NextRequest('http://t', { method: 'PUT', body: '{}' });
    const res = await PUT(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(401);
  });

  it('수강 X 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(null);
    const req = new NextRequest('http://t', { method: 'PUT', body: JSON.stringify({ loungeMapPreset: 'garden' }) });
    const res = await PUT(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(403);
  });

  it('student 역할 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    const req = new NextRequest('http://t', { method: 'PUT', body: JSON.stringify({ loungeMapPreset: 'cafe' }) });
    const res = await PUT(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(403);
  });

  it('유효하지 않은 맵 400', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } } as never);
    const req = new NextRequest('http://t', { method: 'PUT', body: JSON.stringify({ loungeMapPreset: 'unknown-map' }) });
    const res = await PUT(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(400);
  });

  it('정상 200 — 맵 프리셋 저장', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.class.update).mockResolvedValue({ id: 'c1', loungeMapPreset: 'cafe' } as never);
    const req = new NextRequest('http://t', { method: 'PUT', body: JSON.stringify({ loungeMapPreset: 'cafe' }) });
    const res = await PUT(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.loungeMapPreset).toBe('cafe');
    expect(prisma.class.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { loungeMapPreset: 'cafe' },
      select: { id: true, loungeMapPreset: true },
    });
  });

  it('instructor 역할 403 (매니저 전용)', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);
    const req = new NextRequest('http://t', { method: 'PUT', body: JSON.stringify({ loungeMapPreset: 'office' }) });
    const res = await PUT(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(403);
  });

  it('manager 역할 200', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'MANAGER' } as never);
    vi.mocked(prisma.class.update).mockResolvedValue({ id: 'c1', loungeMapPreset: 'office' } as never);
    const req = new NextRequest('http://t', { method: 'PUT', body: JSON.stringify({ loungeMapPreset: 'office' }) });
    const res = await PUT(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(200);
  });

  it('clearCustomMap: true → loungeMapCustom: null 포함하여 update 호출', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.class.update).mockResolvedValue({ id: 'c1', loungeMapPreset: 'garden' } as never);
    const req = new NextRequest('http://t', {
      method: 'PUT',
      body: JSON.stringify({ loungeMapPreset: 'garden', clearCustomMap: true }),
    });
    const res = await PUT(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(200);
    expect(prisma.class.update).toHaveBeenCalledWith({
      where: { id: 'c1' },
      data: { loungeMapPreset: 'garden', loungeMapCustom: null },
      select: { id: true, loungeMapPreset: true },
    });
  });
});
