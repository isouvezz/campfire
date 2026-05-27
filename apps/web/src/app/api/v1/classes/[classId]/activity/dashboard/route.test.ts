import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    enrollment: { findUnique: vi.fn(), findMany: vi.fn() },
    dwellSession: { findMany: vi.fn() },
    $queryRaw: vi.fn(),
  },
}));

import { GET } from './route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const makeParams = (classId: string) => ({ params: Promise.resolve({ classId }) });
const makeReq = (qs: string) =>
  new NextRequest(`http://t/api/v1/classes/c1/activity/dashboard?${qs}`, { method: 'GET' });

type JsonBody = {
  data?: {
    heatmap: Array<{ dayOfWeek: number; hour: number; durationSec: number }>;
    timeseries: Array<{ date: string; durationSec: number; uniqueUsers: number }>;
    timeline: {
      members: Array<{ userId: string; name: string }>;
      sessions: Array<{
        userId: string;
        type: string;
        targetId: string | null;
        startedAt: string;
        endedAt: string | null;
      }>;
    };
    rangeStart: string;
    rangeEnd: string;
  };
  error?: { code: string; message: string };
};

/**
 * 두 raw query(heatmap, timeseries) → dwellSession.findMany → enrollment.findMany 순서대로
 * Promise.all에 들어가므로 $queryRaw 첫 호출 = heatmap, 두 번째 = timeseries.
 */
function mockHappyPath(opts?: {
  heatmap?: unknown[];
  timeseries?: unknown[];
  sessions?: unknown[];
  members?: unknown[];
}) {
  const heatmap = opts?.heatmap ?? [];
  const timeseries = opts?.timeseries ?? [];
  const sessions = opts?.sessions ?? [];
  const members = opts?.members ?? [];
  vi.mocked(prisma.$queryRaw)
    .mockResolvedValueOnce(heatmap as never)
    .mockResolvedValueOnce(timeseries as never);
  vi.mocked(prisma.dwellSession.findMany).mockResolvedValue(sessions as never);
  vi.mocked(prisma.enrollment.findMany).mockResolvedValue(members as never);
}

describe('GET /api/v1/classes/[classId]/activity/dashboard', () => {
  beforeEach(() => vi.clearAllMocks());

  it('미인증 — 401', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const res = await GET(makeReq('start=2026-05-01&end=2026-05-08'), makeParams('c1'));
    expect(res.status).toBe(401);
  });

  it('잘못된 날짜 형식 — 400', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } } as never);
    const res = await GET(makeReq('start=oops&end=2026-05-08'), makeParams('c1'));
    expect(res.status).toBe(400);
    const body = (await res.json()) as JsonBody;
    expect(body.error?.code).toBe('BAD_REQUEST');
  });

  it('range > 30일 — 400 RANGE_TOO_LARGE', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } } as never);
    // 2026-05-01 → 2026-06-15 = 45일
    const res = await GET(makeReq('start=2026-05-01&end=2026-06-15'), makeParams('c1'));
    expect(res.status).toBe(400);
    const body = (await res.json()) as JsonBody;
    expect(body.error?.code).toBe('RANGE_TOO_LARGE');
  });

  it('enrollment 없고 ADMIN 아니면 — 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(null);
    const res = await GET(makeReq('start=2026-05-01&end=2026-05-08'), makeParams('c1'));
    expect(res.status).toBe(403);
    expect(prisma.dwellSession.findMany).not.toHaveBeenCalled();
  });

  it('STUDENT enrollment (management 아님)도 — 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    const res = await GET(makeReq('start=2026-05-01&end=2026-05-08'), makeParams('c1'));
    expect(res.status).toBe(403);
    expect(prisma.dwellSession.findMany).not.toHaveBeenCalled();
  });

  it('INSTRUCTOR enrollment — 403 (매니저 전용)', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'INSTRUCTOR' } as never);

    const res = await GET(makeReq('start=2026-05-01&end=2026-05-08'), makeParams('c1'));
    expect(res.status).toBe(403);
    expect(prisma.dwellSession.findMany).not.toHaveBeenCalled();
  });

  it('MANAGER enrollment — 200 + heatmap/timeseries/timeline 배열 반환', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'MANAGER' } as never);
    mockHappyPath();

    const res = await GET(makeReq('start=2026-05-01&end=2026-05-08'), makeParams('c1'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as JsonBody;
    expect(body.data).toBeDefined();
    expect(Array.isArray(body.data!.heatmap)).toBe(true);
    expect(Array.isArray(body.data!.timeseries)).toBe(true);
    expect(Array.isArray(body.data!.timeline.members)).toBe(true);
    expect(Array.isArray(body.data!.timeline.sessions)).toBe(true);
    expect(body.data!.heatmap).toHaveLength(0);
    expect(body.data!.timeseries).toHaveLength(0);
    expect(typeof body.data!.rangeStart).toBe('string');
    expect(typeof body.data!.rangeEnd).toBe('string');
  });

  it('ADMIN bypass — enrollment 조회 없이 200', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    mockHappyPath();

    const res = await GET(makeReq('start=2026-05-01&end=2026-05-08'), makeParams('c1'));
    expect(res.status).toBe(200);
    expect(prisma.enrollment.findUnique).not.toHaveBeenCalled();
    expect(prisma.dwellSession.findMany).toHaveBeenCalled();
  });

  it('heatmap dayOfWeek 0-6 / hour 0-23 범위 매핑', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    mockHappyPath({
      heatmap: [
        { dayOfWeek: 0, hour: 0, durationSec: 100 },
        { dayOfWeek: 3, hour: 14, durationSec: 500 },
        { dayOfWeek: 6, hour: 23, durationSec: 250 },
      ],
    });

    const res = await GET(makeReq('start=2026-05-01&end=2026-05-08'), makeParams('c1'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as JsonBody;
    expect(body.data!.heatmap).toHaveLength(3);
    for (const bucket of body.data!.heatmap) {
      expect(bucket.dayOfWeek).toBeGreaterThanOrEqual(0);
      expect(bucket.dayOfWeek).toBeLessThanOrEqual(6);
      expect(bucket.hour).toBeGreaterThanOrEqual(0);
      expect(bucket.hour).toBeLessThanOrEqual(23);
      expect(typeof bucket.durationSec).toBe('number');
    }
  });

  it('timeline 응답에 클래스 멤버 + 세션 모두 포함', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    const startedAt = new Date('2026-05-02T10:00:00Z');
    const endedAt = new Date('2026-05-02T10:45:00Z');
    mockHappyPath({
      sessions: [
        {
          userId: 'u-student',
          type: 'CHAT_CHANNEL',
          targetId: 'ch-1',
          startedAt,
          endedAt,
        },
        {
          userId: 'u-student',
          type: 'LOUNGE',
          targetId: null,
          startedAt: new Date('2026-05-03T01:00:00Z'),
          endedAt: null,
        },
      ],
      members: [
        { userId: 'u-student', user: { name: '김학생' } },
        { userId: 'u-instructor', user: { name: '강사' } },
      ],
    });

    const res = await GET(makeReq('start=2026-05-01&end=2026-05-08'), makeParams('c1'));
    expect(res.status).toBe(200);
    const body = (await res.json()) as JsonBody;
    expect(body.data!.timeline.members).toEqual([
      { userId: 'u-student', name: '김학생' },
      { userId: 'u-instructor', name: '강사' },
    ]);
    expect(body.data!.timeline.sessions).toHaveLength(2);
    expect(body.data!.timeline.sessions[0]).toMatchObject({
      userId: 'u-student',
      type: 'CHAT_CHANNEL',
      targetId: 'ch-1',
      startedAt: startedAt.toISOString(),
      endedAt: endedAt.toISOString(),
    });
    expect(body.data!.timeline.sessions[1]).toMatchObject({
      userId: 'u-student',
      type: 'LOUNGE',
      targetId: null,
      endedAt: null,
    });
  });
});
