import { describe, it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findUnique: vi.fn() },
    capture: { findUnique: vi.fn() },
    captureSkip: { findUnique: vi.fn(), create: vi.fn() },
  },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
import { POST } from '../route';

function req(body: object) {
  return new Request('http://x/api/v1/camera-captures/skip', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

describe('POST /api/v1/camera-captures/skip', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'USER' } });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ userId: 'u-1' });
    mockPrisma.capture.findUnique.mockResolvedValue(null);
    mockPrisma.captureSkip.findUnique.mockResolvedValue(null);
    mockPrisma.captureSkip.create.mockResolvedValue({ id: 'sk-1' });
  });

  it('정상 스킵 기록 201', async () => {
    const res = await POST(req({ jobId: 'cap-202605261000', classId: 'c-1', reason: 'CAMERA_OFF' }));
    expect(res.status).toBe(201);
    expect(mockPrisma.captureSkip.create).toHaveBeenCalled();
  });
  it('미인증 401', async () => {
    mockAuth.mockResolvedValue(null);
    expect((await POST(req({ jobId: 'cap-1', classId: 'c-1', reason: 'CAMERA_OFF' }))).status).toBe(401);
  });
  it('잘못된 reason 400', async () => {
    expect((await POST(req({ jobId: 'cap-1', classId: 'c-1', reason: 'NOPE' }))).status).toBe(400);
  });
  it('미등록 클래스 403', async () => {
    mockPrisma.enrollment.findUnique.mockResolvedValue(null);
    expect((await POST(req({ jobId: 'cap-1', classId: 'c-1', reason: 'CAMERA_OFF' }))).status).toBe(403);
  });
  it('이미 capture 있으면 skip 생성 안 함(200 dedupe)', async () => {
    mockPrisma.capture.findUnique.mockResolvedValue({ id: 'cap-x' });
    const res = await POST(req({ jobId: 'cap-1', classId: 'c-1', reason: 'CAMERA_OFF' }));
    expect(res.status).toBe(200);
    expect(mockPrisma.captureSkip.create).not.toHaveBeenCalled();
  });
});
