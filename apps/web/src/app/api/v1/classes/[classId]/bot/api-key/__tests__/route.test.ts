import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    enrollment: { findUnique: vi.fn() },
    class: { findUnique: vi.fn() },
    classBot: { findUnique: vi.fn(), create: vi.fn() },
    user: { create: vi.fn(), update: vi.fn() },
    $transaction: vi.fn(async (fn: (tx: unknown) => unknown) => fn(mockPrisma)),
  },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { POST } from '../route';

const params = Promise.resolve({ classId: 'c1' });
const req = () => new Request('http://x', { method: 'POST' });

describe('POST bot/api-key — 재발급', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockPrisma.class.findUnique.mockResolvedValue({ id: 'c1', name: '테스트 클래스' });
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(mockPrisma));
  });

  it('미인증이면 401', async () => {
    mockAuth.mockResolvedValue(null);
    const res = await POST(req(), { params });
    expect(res.status).toBe(401);
  });

  it('학생(관리역할 아님)이면 403', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
    mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'STUDENT' });
    const res = await POST(req(), { params });
    expect(res.status).toBe(403);
  });

  it('봇이 있으면 키만 재발급하고 1회 반환', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'admin', role: 'ADMIN' } });
    mockPrisma.classBot.findUnique.mockResolvedValue({ classId: 'c1', userId: 'bot1' });
    const res = await POST(req(), { params });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(typeof json.data.apiKey).toBe('string');
    expect(json.data.apiKey.length).toBeGreaterThan(10);
    expect(mockPrisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'bot1' }, data: expect.objectContaining({ apiKey: json.data.apiKey }) }),
    );
    expect(mockPrisma.user.create).not.toHaveBeenCalled();
  });

  it('봇이 없으면 봇 생성 후 키 반환', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'admin', role: 'ADMIN' } });
    mockPrisma.classBot.findUnique.mockResolvedValue(null);
    mockPrisma.user.create.mockResolvedValue({ id: 'newbot' });
    mockPrisma.classBot.create.mockResolvedValue({ classId: 'c1', userId: 'newbot' });
    const res = await POST(req(), { params });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(typeof json.data.apiKey).toBe('string');
    expect(mockPrisma.user.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ globalRole: 'BOT', apiKey: json.data.apiKey }) }),
    );
  });

  it('클래스 없으면 404', async () => {
    mockAuth.mockResolvedValue({ user: { id: 'admin', role: 'ADMIN' } });
    mockPrisma.class.findUnique.mockResolvedValue(null);
    const res = await POST(req(), { params });
    expect(res.status).toBe(404);
  });
});
