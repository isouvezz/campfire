import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { enrollment: { findUnique: vi.fn() } } }));
vi.mock('livekit-server-sdk', () => ({
  RoomServiceClient: vi.fn().mockImplementation(() => ({
    listParticipants: vi.fn().mockResolvedValue([{ identity: 'u1' }, { identity: 'u2' }]),
  })),
}));
vi.mock('@/lib/env', () => ({
  env: { livekit: { apiKey: () => 'k', apiSecret: () => 's', host: 'http://livekit:7880' } },
}));

import { GET } from '../route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

describe('GET /api/v1/classes/[classId]/lounge-roster', () => {
  beforeEach(() => vi.clearAllMocks());

  it('미인증 401', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const req = new NextRequest('http://t');
    const res = await GET(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(401);
  });

  it('수강 X 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(null);
    const req = new NextRequest('http://t');
    const res = await GET(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(403);
  });

  it('정상 — count 반환', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    const req = new NextRequest('http://t');
    const res = await GET(req, { params: Promise.resolve({ classId: 'c1' }) });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.count).toBe(2);
  });
});
