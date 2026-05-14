import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    loungeMessage: { findMany: vi.fn() },
    enrollment: { findMany: vi.fn() },
  },
}));
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }));

import { GET } from '../route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const makeMsg = (overrides = {}) => ({
  id: 'msg1',
  classId: 'c1',
  userId: 'u1',
  text: 'hello',
  createdAt: new Date('2026-05-13T10:00:00Z'),
  deletedAt: null,
  user: { name: 'Alice' },
  class: { name: 'Class A' },
  ...overrides,
});

describe('GET /api/v1/admin/lounge-chat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.enrollment.findMany).mockResolvedValue([]);
  });

  it('미인증 401', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const req = new NextRequest('http://t');
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('비-admin 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    const req = new NextRequest('http://t');
    const res = await GET(req);
    expect(res.status).toBe(403);
  });

  it('admin 200 — 기본 조회', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.loungeMessage.findMany).mockResolvedValue([makeMsg()] as never);
    const req = new NextRequest('http://t');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.messages).toHaveLength(1);
    expect(json.data.hasMore).toBe(false);
    expect(json.data.nextCursor).toBeNull();
  });

  it('classId 필터 적용', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.loungeMessage.findMany).mockResolvedValue([] as never);
    const req = new NextRequest('http://t?classId=c1');
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.loungeMessage.findMany)).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ classId: 'c1' }) }),
    );
  });

  it('userId 필터 적용', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.loungeMessage.findMany).mockResolvedValue([] as never);
    const req = new NextRequest('http://t?userId=u1');
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(vi.mocked(prisma.loungeMessage.findMany)).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ userId: 'u1' }) }),
    );
  });

  it('includeDeleted=true 시 deletedAt 필터 없음', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.loungeMessage.findMany).mockResolvedValue([
      makeMsg({ deletedAt: new Date('2026-05-13T11:00:00Z') }),
    ] as never);
    const req = new NextRequest('http://t?includeDeleted=true');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.messages[0].deletedAt).not.toBeNull();
  });

  it('includeDeleted=false 시 deletedAt: null 조건 포함', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.loungeMessage.findMany).mockResolvedValue([] as never);
    const req = new NextRequest('http://t');
    await GET(req);
    expect(vi.mocked(prisma.loungeMessage.findMany)).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ deletedAt: null }) }),
    );
  });

  it('cursor pagination — hasMore true + nextCursor 설정', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    // Return limit+1 rows (default limit=50, so 51)
    const rows = Array.from({ length: 51 }, (_, i) =>
      makeMsg({ id: `msg${i}`, createdAt: new Date(Date.now() - i * 1000) }),
    );
    vi.mocked(prisma.loungeMessage.findMany).mockResolvedValue(rows as never);
    const req = new NextRequest('http://t');
    const res = await GET(req);
    const json = await res.json();
    expect(json.data.hasMore).toBe(true);
    expect(json.data.nextCursor).not.toBeNull();
    expect(json.data.messages).toHaveLength(50);
  });
});
