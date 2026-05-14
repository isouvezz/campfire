import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    enrollment: { findUnique: vi.fn(), findMany: vi.fn() },
    loungeMessage: { create: vi.fn(), findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
  },
}));
vi.mock('@campfire/shared', () => ({
  canUseLoungePowerTools: vi.fn().mockReturnValue(false),
  isManagementRole: vi.fn().mockReturnValue(false),
}));
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn() }));

import { POST, GET } from '../route';
import { DELETE } from '../[messageId]/route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const makeParams = (classId: string) => ({ params: Promise.resolve({ classId }) });
const makeDeleteParams = (classId: string, messageId: string) => ({ params: Promise.resolve({ classId, messageId }) });

/** Generate unique userId per test to avoid rate-limit cross-contamination */
let testSeq = 0;
function uniqueUserId() { return `u_test_${++testSeq}`; }

describe('POST /api/v1/classes/[classId]/lounge-chat', () => {
  beforeEach(() => vi.clearAllMocks());

  it('미인증 401', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const req = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({ text: 'hello' }) });
    const res = await POST(req, makeParams('c1'));
    expect(res.status).toBe(401);
  });

  it('수강 X 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: uniqueUserId(), role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(null);
    const req = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({ text: 'hello' }) });
    const res = await POST(req, makeParams('c1'));
    expect(res.status).toBe(403);
  });

  it('빈 text 400', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: uniqueUserId(), role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    const req = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({ text: '   ' }) });
    const res = await POST(req, makeParams('c1'));
    expect(res.status).toBe(400);
  });

  it('100자 초과 400', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: uniqueUserId(), role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    const req = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({ text: 'a'.repeat(101) }) });
    const res = await POST(req, makeParams('c1'));
    expect(res.status).toBe(400);
  });

  it('text 필드 없음 400', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: uniqueUserId(), role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    const req = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({}) });
    const res = await POST(req, makeParams('c1'));
    expect(res.status).toBe(400);
  });

  it('정상 200', async () => {
    const uid = uniqueUserId();
    vi.mocked(auth).mockResolvedValue({ user: { id: uid, role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(prisma.loungeMessage.create).mockResolvedValue({
      id: 'msg1',
      userId: uid,
      classId: 'c1',
      text: 'hello',
      createdAt: new Date('2026-05-13T10:00:00Z'),
      deletedAt: null,
      user: { name: 'Alice' },
    } as never);
    const req = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({ text: 'hello' }) });
    const res = await POST(req, makeParams('c1'));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.id).toBe('msg1');
    expect(json.data.text).toBe('hello');
    expect(json.data.userName).toBe('Alice');
  });

  it('400ms 내 연속 전송 시 429 (C3)', async () => {
    const uid = uniqueUserId();
    vi.mocked(auth).mockResolvedValue({ user: { id: uid, role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(prisma.loungeMessage.create).mockResolvedValue({
      id: 'msg_rl',
      userId: uid,
      classId: 'c_rl',
      text: 'hello',
      createdAt: new Date(),
      deletedAt: null,
      user: { name: 'Bob' },
    } as never);

    // First request should succeed
    const req1 = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({ text: 'first' }) });
    const res1 = await POST(req1, { params: Promise.resolve({ classId: 'c_rl' }) });
    expect(res1.status).toBe(200);

    // Immediate second request (same userId:classId, within 400ms) should be rate-limited
    const req2 = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({ text: 'second' }) });
    const res2 = await POST(req2, { params: Promise.resolve({ classId: 'c_rl' }) });
    expect(res2.status).toBe(429);
    const json2 = await res2.json();
    expect(json2.error.code).toBe('RATE_LIMIT');
  });
});

describe('GET /api/v1/classes/[classId]/lounge-chat', () => {
  beforeEach(() => vi.clearAllMocks());

  it('미인증 401', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const req = new NextRequest('http://t');
    const res = await GET(req, makeParams('c1'));
    expect(res.status).toBe(401);
  });

  it('수강 X 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: uniqueUserId(), role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(null);
    const req = new NextRequest('http://t');
    const res = await GET(req, makeParams('c1'));
    expect(res.status).toBe(403);
  });

  it('정상 200 — messages 반환', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: uniqueUserId(), role: 'USER' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(prisma.loungeMessage.findMany).mockResolvedValue([
      {
        id: 'msg1',
        userId: 'u1',
        classId: 'c1',
        text: 'hi',
        createdAt: new Date('2026-05-13T10:00:00Z'),
        deletedAt: null,
        user: { name: 'Alice' },
      },
    ] as never);
    vi.mocked(prisma.enrollment.findMany).mockResolvedValue([{ userId: 'u1', role: 'STUDENT' }] as never);
    const req = new NextRequest('http://t');
    const res = await GET(req, makeParams('c1'));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.messages).toHaveLength(1);
    expect(json.data.hasMore).toBe(false);
  });
});

describe('DELETE /api/v1/classes/[classId]/lounge-chat/[messageId]', () => {
  beforeEach(() => vi.clearAllMocks());

  it('미인증 401', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const req = new NextRequest('http://t', { method: 'DELETE' });
    const res = await DELETE(req, makeDeleteParams('c1', 'msg1'));
    expect(res.status).toBe(401);
  });

  it('메시지 없음 404', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: uniqueUserId(), role: 'USER' } } as never);
    vi.mocked(prisma.loungeMessage.findUnique).mockResolvedValue(null);
    const req = new NextRequest('http://t', { method: 'DELETE' });
    const res = await DELETE(req, makeDeleteParams('c1', 'msg1'));
    expect(res.status).toBe(404);
  });

  it('타인 메시지 삭제 권한 없음 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: uniqueUserId(), role: 'USER' } } as never);
    vi.mocked(prisma.loungeMessage.findUnique).mockResolvedValue({ id: 'msg1', userId: 'u1_owner', classId: 'c1' } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    const req = new NextRequest('http://t', { method: 'DELETE' });
    const res = await DELETE(req, makeDeleteParams('c1', 'msg1'));
    expect(res.status).toBe(403);
  });

  it('본인 메시지 삭제 200', async () => {
    const uid = uniqueUserId();
    vi.mocked(auth).mockResolvedValue({ user: { id: uid, role: 'USER' } } as never);
    vi.mocked(prisma.loungeMessage.findUnique).mockResolvedValue({ id: 'msg1', userId: uid, classId: 'c1' } as never);
    vi.mocked(prisma.loungeMessage.update).mockResolvedValue({ id: 'msg1' } as never);
    const req = new NextRequest('http://t', { method: 'DELETE' });
    const res = await DELETE(req, makeDeleteParams('c1', 'msg1'));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.ok).toBe(true);
  });

  it('admin은 타인 메시지 삭제 가능 200', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.loungeMessage.findUnique).mockResolvedValue({ id: 'msg1', userId: 'u1', classId: 'c1' } as never);
    vi.mocked(prisma.loungeMessage.update).mockResolvedValue({ id: 'msg1' } as never);
    const req = new NextRequest('http://t', { method: 'DELETE' });
    const res = await DELETE(req, makeDeleteParams('c1', 'msg1'));
    expect(res.status).toBe(200);
  });
});
