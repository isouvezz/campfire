import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { userBlock: { findMany: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() } },
}));

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { GET, POST } from '../route';
import { DELETE } from '../[userId]/route';

const postReq = (body: unknown) =>
  new Request('http://localhost/api/v1/blocks', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

describe('blocks route', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
  });

  it('POST 401 미인증', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    expect((await POST(postReq({ blockedId: 'u2' }))).status).toBe(401);
  });

  it('POST 400 blockedId 미입력', async () => {
    expect((await POST(postReq({}))).status).toBe(400);
    expect(prisma.userBlock.upsert).not.toHaveBeenCalled();
  });

  it('POST 400 본인 차단', async () => {
    expect((await POST(postReq({ blockedId: 'u1' }))).status).toBe(400);
    expect(prisma.userBlock.upsert).not.toHaveBeenCalled();
  });

  it('POST 201 정상 차단 + upsert 호출', async () => {
    vi.mocked(prisma.userBlock.upsert).mockResolvedValue({} as never);
    const res = await POST(postReq({ blockedId: 'u2' }));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ data: { ok: true } });
    expect(prisma.userBlock.upsert).toHaveBeenCalledWith({
      where: { blockerId_blockedId: { blockerId: 'u1', blockedId: 'u2' } },
      update: {},
      create: { blockerId: 'u1', blockedId: 'u2' },
    });
  });

  it('GET 200 차단 목록 반환', async () => {
    vi.mocked(prisma.userBlock.findMany).mockResolvedValue(
      [{ blockedId: 'u2' }, { blockedId: 'u3' }] as never,
    );
    const res = await GET();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { blockedUserIds: ['u2', 'u3'] } });
  });

  it('DELETE 200 차단 해제 + deleteMany 호출', async () => {
    vi.mocked(prisma.userBlock.deleteMany).mockResolvedValue({ count: 1 } as never);
    const res = await DELETE(new Request('http://localhost/api/v1/blocks/u2', { method: 'DELETE' }), {
      params: Promise.resolve({ userId: 'u2' }),
    });
    expect(res.status).toBe(200);
    expect(prisma.userBlock.deleteMany).toHaveBeenCalledWith({
      where: { blockerId: 'u1', blockedId: 'u2' },
    });
  });
});
