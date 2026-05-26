import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: { capture: { findUnique: vi.fn() } },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { GET } from '../route';
function req(qs: string) { return new Request(`http://x/api/v1/camera-captures/status?${qs}`); }

describe('GET camera-captures status', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'USER' } });
  });
  it('캡쳐 있으면 captured:true', async () => {
    mockPrisma.capture.findUnique.mockResolvedValue({ id: 'cap-x' });
    const res = await GET(req('jobId=cap-202605261000'));
    expect(res.status).toBe(200);
    expect((await res.json()).data.captured).toBe(true);
  });
  it('캡쳐 없으면 captured:false', async () => {
    mockPrisma.capture.findUnique.mockResolvedValue(null);
    expect((await (await GET(req('jobId=cap-1'))).json()).data.captured).toBe(false);
  });
  it('미인증 401', async () => {
    mockAuth.mockResolvedValue(null);
    expect((await GET(req('jobId=cap-1'))).status).toBe(401);
  });
  it('jobId 누락 400', async () => {
    expect((await GET(req(''))).status).toBe(400);
  });
});
