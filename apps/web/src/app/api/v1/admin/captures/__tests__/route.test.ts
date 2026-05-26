import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: { capture: { findMany: vi.fn() }, captureSkip: { findMany: vi.fn() }, enrollment: { findMany: vi.fn() } },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { GET } from '../route';
function req(qs: string) { return new Request(`http://x/api/v1/admin/captures?${qs}`); }

describe('GET admin captures', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'a', role: 'ADMIN' } });
    mockPrisma.capture.findMany.mockResolvedValue([]);
    mockPrisma.captureSkip.findMany.mockResolvedValue([]);
    mockPrisma.enrollment.findMany.mockResolvedValue([]);
  });
  it('ADMIN + classId + date → 200', async () => {
    expect((await GET(req('classId=c-1&date=2026-05-26'))).status).toBe(200);
  });
  it('비ADMIN → 403', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u', role: 'USER' } });
    expect((await GET(req('classId=c-1&date=2026-05-26'))).status).toBe(403);
  });
  it('classId 누락 → 400', async () => {
    expect((await GET(req('date=2026-05-26'))).status).toBe(400);
  });
});
