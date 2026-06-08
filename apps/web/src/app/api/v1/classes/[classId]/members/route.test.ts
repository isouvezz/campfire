import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GET } from './route';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { enrollment: { findUnique: vi.fn(), findMany: vi.fn() } },
}));

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const ctx = { params: Promise.resolve({ classId: 'cls-1' }) };
const makeReq = () => new Request('http://localhost/members');

describe('GET classes/[classId]/members', () => {
  beforeEach(() => vi.clearAllMocks());

  it('탈퇴(비활성) 사용자를 명단에서 제외 — where에 user.isActive=true 필터 적용', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin-1', role: 'ADMIN' } } as never);
    // 활성 사용자만 반환되도록 mock (필터가 DB 단에서 비활성 사용자를 제거한 결과 가정)
    vi.mocked(prisma.enrollment.findMany).mockResolvedValue([
      {
        role: 'STUDENT',
        enrolledAt: new Date('2026-01-01T00:00:00Z'),
        user: { id: 'active-1', name: '활성 사용자', email: 'a@x.com', avatarUrl: null, status: 'ONLINE', statusMessage: null, statusEmoji: null },
      },
    ] as never);

    const res = await GET(makeReq(), ctx);
    expect(res.status).toBe(200);

    // where 절에 비활성 사용자 숨김 필터가 들어갔는지 검증
    expect(prisma.enrollment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ classId: 'cls-1', user: { isActive: true } }) }),
    );

    // 반환 명단에 비활성 사용자가 포함되지 않음
    const body = await res.json();
    expect(body.data).toHaveLength(1);
    expect(body.data[0].userId).toBe('active-1');
    expect(body.data.some((m: { name: string }) => m.name === '탈퇴한 사용자')).toBe(false);
  });
});
