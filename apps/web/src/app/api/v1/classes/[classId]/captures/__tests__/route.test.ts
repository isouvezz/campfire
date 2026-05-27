import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma, mockCanView } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    capture: { findMany: vi.fn() },
    captureSkip: { findMany: vi.fn() },
    enrollment: { findMany: vi.fn() },
  },
  mockCanView: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/capture-access', () => ({ canViewCaptures: mockCanView }));
import { GET } from '../route';

function ctx() { return { params: Promise.resolve({ classId: 'c-1' }) }; }
function req(qs = 'date=2026-05-26') { return new Request(`http://x/api/v1/classes/c-1/captures?${qs}`); }

describe('GET class captures', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'm-1', role: 'USER' } });
    mockCanView.mockResolvedValue(true);
    mockPrisma.capture.findMany.mockResolvedValue([]);
    mockPrisma.captureSkip.findMany.mockResolvedValue([]);
    mockPrisma.enrollment.findMany.mockResolvedValue([{ userId: 'u1', user: { name: 'A' } }]);
  });

  it('매니저면 200 + jobs/roster 반환', async () => {
    const res = await GET(req(), ctx());
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data).toHaveProperty('jobs');
    expect(json.data).toHaveProperty('roster');
  });
  it('권한 없으면 403', async () => {
    mockCanView.mockResolvedValue(false);
    expect((await GET(req(), ctx())).status).toBe(403);
  });
  it('미인증 401', async () => {
    mockAuth.mockResolvedValue(null);
    expect((await GET(req(), ctx())).status).toBe(401);
  });
  it('date 누락 400', async () => {
    expect((await GET(req(''), ctx())).status).toBe(400);
  });
});
