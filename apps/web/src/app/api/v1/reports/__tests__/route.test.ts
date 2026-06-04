import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    report: { create: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    message: { findUnique: vi.fn(), findMany: vi.fn() },
  },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { GET, POST } from '../route';
import { PATCH } from '../[id]/route';

const postReq = (body: unknown) =>
  new Request('http://localhost/api/v1/reports', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const getReq = (qs: string) => new Request(`http://localhost/api/v1/reports?${qs}`);

const patchReq = (body: unknown) =>
  new Request('http://localhost/api/v1/reports/r1', {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const validBody = {
  targetType: 'USER',
  targetUserId: 'u2',
  classId: 'c1',
  reason: 'SPAM',
};

describe('reports route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
    // 기본: 신고자는 클래스 멤버
    mockPrisma.enrollment.findUnique.mockResolvedValue({ id: 'e1' });
  });

  describe('POST', () => {
    it('401 미인증', async () => {
      mockAuth.mockResolvedValue(null);
      expect((await POST(postReq(validBody))).status).toBe(401);
    });

    it('400 필수 필드 누락', async () => {
      expect((await POST(postReq({ targetType: 'USER' }))).status).toBe(400);
      expect(mockPrisma.report.create).not.toHaveBeenCalled();
    });

    it('400 본인 신고', async () => {
      expect((await POST(postReq({ ...validBody, targetUserId: 'u1' }))).status).toBe(400);
      expect(mockPrisma.report.create).not.toHaveBeenCalled();
    });

    it('400 잘못된 사유', async () => {
      expect((await POST(postReq({ ...validBody, reason: 'NOPE' }))).status).toBe(400);
      expect(mockPrisma.report.create).not.toHaveBeenCalled();
    });

    it('201 정상 + create 검증', async () => {
      mockPrisma.report.create.mockResolvedValue({ id: 'r1' });
      const res = await POST(postReq({ ...validBody, targetMessageId: 'm1', note: 'bad guy' }));
      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({ data: { ok: true } });
      expect(mockPrisma.report.create).toHaveBeenCalledWith({
        data: {
          reporterId: 'u1',
          targetType: 'USER',
          targetUserId: 'u2',
          targetMessageId: 'm1',
          classId: 'c1',
          reason: 'SPAM',
          note: 'bad guy',
        },
      });
    });

    it('201 note 누락 시 null', async () => {
      mockPrisma.report.create.mockResolvedValue({ id: 'r1' });
      await POST(postReq(validBody));
      expect(mockPrisma.report.create).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ note: null, targetMessageId: null }) }),
      );
    });
  });

  describe('GET', () => {
    it('403 권한 없음 (일반 수강생)', async () => {
      mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
      const res = await GET(getReq('classId=c1'));
      expect(res.status).toBe(403);
      expect(mockPrisma.report.findMany).not.toHaveBeenCalled();
    });

    it('200 매니저 목록 반환', async () => {
      mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'MANAGER' });
      mockPrisma.report.findMany.mockResolvedValue([{ id: 'r1' }]);
      const res = await GET(getReq('classId=c1'));
      expect(res.status).toBe(200);
      // GET이 신고된 메시지 내용을 enrich(targetMessageContent). targetMessageId 없으면 null.
      expect(await res.json()).toEqual({ data: { reports: [{ id: 'r1', targetMessageContent: null }] } });
      expect(mockPrisma.report.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { classId: 'c1', status: 'PENDING' } }),
      );
    });

    it('200 ADMIN은 enrollment 없이 통과', async () => {
      mockAuth.mockResolvedValue({ user: { id: 'a1', role: 'ADMIN' } });
      mockPrisma.report.findMany.mockResolvedValue([]);
      const res = await GET(getReq('classId=c1&status=RESOLVED'));
      expect(res.status).toBe(200);
      expect(mockPrisma.enrollment.findUnique).not.toHaveBeenCalled();
      expect(mockPrisma.report.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { classId: 'c1', status: 'RESOLVED' } }),
      );
    });
  });

  describe('PATCH', () => {
    it('400 잘못된 상태(PENDING)', async () => {
      const res = await PATCH(patchReq({ status: 'PENDING' }), { params: Promise.resolve({ id: 'r1' }) });
      expect(res.status).toBe(400);
      expect(mockPrisma.report.update).not.toHaveBeenCalled();
    });

    it('403 권한 없음', async () => {
      mockPrisma.report.findUnique.mockResolvedValue({ classId: 'c1' });
      mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
      const res = await PATCH(patchReq({ status: 'RESOLVED' }), { params: Promise.resolve({ id: 'r1' }) });
      expect(res.status).toBe(403);
      expect(mockPrisma.report.update).not.toHaveBeenCalled();
    });

    it('200 매니저 상태 전이 RESOLVED', async () => {
      mockPrisma.report.findUnique.mockResolvedValue({ classId: 'c1' });
      mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'MANAGER' });
      mockPrisma.report.update.mockResolvedValue({ id: 'r1' });
      const res = await PATCH(patchReq({ status: 'RESOLVED', resolutionNote: '처리함' }), {
        params: Promise.resolve({ id: 'r1' }),
      });
      expect(res.status).toBe(200);
      expect(mockPrisma.report.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'r1' },
          data: expect.objectContaining({ status: 'RESOLVED', resolvedById: 'u1', resolutionNote: '처리함' }),
        }),
      );
    });
  });
});
