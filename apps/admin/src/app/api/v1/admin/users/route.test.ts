import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { user: { count: vi.fn(), findMany: vi.fn() } },
}));
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }));

import { GET } from './route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const asMock = (f: unknown) => f as ReturnType<typeof vi.fn>;
function req(qs: string) {
  return new NextRequest(`http://localhost/api/v1/admin/users${qs}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  asMock(auth).mockResolvedValue({ user: { id: 'admin-1', role: 'ADMIN' } });
  asMock(prisma.user.count).mockResolvedValue(150);
  asMock(prisma.user.findMany).mockResolvedValue([]);
});

describe('GET /api/v1/admin/users — offset 페이지네이션', () => {
  it('비ADMIN → 403', async () => {
    asMock(auth).mockResolvedValue({ user: { role: 'USER' } });
    const res = await GET(req(''));
    expect(res.status).toBe(403);
  });

  // 회귀 가드: createdAt만으로 정렬하면 동일 timestamp(벌크 임포트) 경계에서 행 누락/중복(CSV 잘림).
  it('정렬에 id 타이브레이커 포함', async () => {
    await GET(req(''));
    const arg = asMock(prisma.user.findMany).mock.calls[0]![0];
    expect(arg.orderBy).toEqual([{ createdAt: 'desc' }, { id: 'desc' }]);
  });

  it('page/size → skip/take 계산 (page3,size50 → skip100,take50)', async () => {
    await GET(req('?page=3&size=50'));
    const arg = asMock(prisma.user.findMany).mock.calls[0]![0];
    expect(arg.skip).toBe(100);
    expect(arg.take).toBe(50);
  });

  it('size는 최대 200으로 클램프', async () => {
    await GET(req('?size=500'));
    expect(asMock(prisma.user.findMany).mock.calls[0]![0].take).toBe(200);
  });

  it('잘못된 size(0·음수·문자)는 기본 50', async () => {
    await GET(req('?size=0'));
    expect(asMock(prisma.user.findMany).mock.calls[0]![0].take).toBe(50);
  });

  it('응답에 page·size·total·totalPages 포함 (150/50=3페이지)', async () => {
    const res = await GET(req('?size=50'));
    const json = await res.json();
    expect(json.pagination).toMatchObject({ page: 1, size: 50, total: 150, totalPages: 3 });
  });

  it('count와 findMany가 동일 where 사용 (totalPages 정합)', async () => {
    await GET(req('?keyword=kim'));
    const countWhere = asMock(prisma.user.count).mock.calls[0]![0].where;
    const findWhere = asMock(prisma.user.findMany).mock.calls[0]![0].where;
    expect(countWhere).toEqual(findWhere);
  });

  it('keyword·classid·role 필터 → where 구성 (구 alias 무관)', async () => {
    await GET(req('?keyword=kim&classid=cls-1&role=STUDENT'));
    const where = asMock(prisma.user.findMany).mock.calls[0]![0].where;
    expect(where.OR).toEqual([
      { name: { contains: 'kim', mode: 'insensitive' } },
      { email: { contains: 'kim', mode: 'insensitive' } },
    ]);
    expect(where.enrollments).toEqual({ some: { classId: 'cls-1', role: 'STUDENT' } });
  });

  it('구 파라미터(q·classId·limit) 호환 alias', async () => {
    await GET(req('?q=lee&classId=cls-9&limit=100'));
    const arg = asMock(prisma.user.findMany).mock.calls[0]![0];
    expect(arg.take).toBe(100);
    expect(arg.where.OR[0]).toEqual({ name: { contains: 'lee', mode: 'insensitive' } });
    expect(arg.where.enrollments).toEqual({ some: { classId: 'cls-9' } });
  });
});
