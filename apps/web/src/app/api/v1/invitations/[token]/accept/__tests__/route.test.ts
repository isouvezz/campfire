import { it, expect, vi, beforeEach } from 'vitest';
const { mockAuth, mockPrisma, mockIssue, mockHash } = vi.hoisted(() => ({
  mockAuth: vi.fn(), mockIssue: vi.fn(), mockHash: vi.fn(),
  mockPrisma: { classInvitation: { findUnique: vi.fn(), update: vi.fn() }, enrollment: { findUnique: vi.fn(), create: vi.fn() }, user: { findUnique: vi.fn(), create: vi.fn() } },
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/session-cookie', () => ({ issueSessionCookie: mockIssue }));
vi.mock('@/lib/auth-password', () => ({ hashPassword: mockHash }));
import { POST } from '../route';
const ctx = { params: Promise.resolve({ token: 'tok' }) };
const future = new Date(Date.now() + 86400_000);
function body(b: unknown) { return new Request('http://x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }); }
beforeEach(() => {
  vi.clearAllMocks();
  mockPrisma.classInvitation.findUnique.mockResolvedValue({ id: 'inv1', classId: 'c1', role: 'STUDENT', revokedAt: null, expiresAt: future, usedCount: 0 });
  mockPrisma.classInvitation.update.mockResolvedValue({});
  mockHash.mockResolvedValue('$2a$10$hash');
});
it('세션 사용자 → Enrollment 생성, 200', async () => {
  mockAuth.mockResolvedValue({ user: { id: 'u1' } });
  mockPrisma.enrollment.findUnique.mockResolvedValue(null);
  mockPrisma.enrollment.create.mockResolvedValue({});
  const res = await POST(body({}), ctx);
  expect(res.status).toBe(200);
  expect(mockPrisma.enrollment.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ userId: 'u1', classId: 'c1', role: 'STUDENT' }) }));
});
it('이미 멤버 → no-op, 200', async () => {
  mockAuth.mockResolvedValue({ user: { id: 'u1' } });
  mockPrisma.enrollment.findUnique.mockResolvedValue({ role: 'MANAGER' });
  const res = await POST(body({}), ctx);
  expect(res.status).toBe(200);
  expect(mockPrisma.enrollment.create).not.toHaveBeenCalled();
});
it('신규 가입 → User+Enrollment+세션, 201', async () => {
  mockAuth.mockResolvedValue(null);
  mockPrisma.user.findUnique.mockResolvedValue(null);
  mockPrisma.user.create.mockResolvedValue({ id: 'newu', name: '홍길동', email: 'h@x.com', globalRole: 'USER', sessionVersion: 0 });
  mockPrisma.enrollment.create.mockResolvedValue({});
  const res = await POST(body({ name: '홍길동', email: 'h@x.com', password: 'pw123456', termsAgreed: true }), ctx);
  expect(res.status).toBe(201);
  expect(mockHash).toHaveBeenCalledWith('pw123456');
  expect(mockIssue).toHaveBeenCalled();
  expect(mockPrisma.user.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ termsAcceptedAt: expect.any(Date), termsVersion: '1.0' }) }));
});
it('신규 가입 약관 미동의 → 400', async () => {
  mockAuth.mockResolvedValue(null);
  mockPrisma.user.findUnique.mockResolvedValue(null);
  const res = await POST(body({ name: '홍길동', email: 'h@x.com', password: 'pw123456' }), ctx);
  expect(res.status).toBe(400);
  expect(mockPrisma.user.create).not.toHaveBeenCalled();
});
it('신규 가입 이메일 기존계정 → 409', async () => {
  mockAuth.mockResolvedValue(null);
  mockPrisma.user.findUnique.mockResolvedValue({ id: 'existing' });
  const res = await POST(body({ name: '홍', email: 'dup@x.com', password: 'pw123456', termsAgreed: true }), ctx);
  expect(res.status).toBe(409);
  expect(mockPrisma.user.create).not.toHaveBeenCalled();
});
it('만료 초대 → 410', async () => {
  mockAuth.mockResolvedValue({ user: { id: 'u1' } });
  mockPrisma.classInvitation.findUnique.mockResolvedValue({ id: 'inv1', classId: 'c1', role: 'STUDENT', revokedAt: null, expiresAt: new Date(Date.now() - 1000), usedCount: 0 });
  expect((await POST(body({}), ctx)).status).toBe(410);
});
it('비로그인 + body 없음 → 401', async () => {
  mockAuth.mockResolvedValue(null);
  expect((await POST(body({}), ctx)).status).toBe(401);
});
