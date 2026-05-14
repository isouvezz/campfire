import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { enrollment: { findUnique: vi.fn() }, user: { findUnique: vi.fn() } },
}));
vi.mock('@/lib/env', () => ({
  env: { livekit: { apiKey: () => 'k', apiSecret: () => 'sssssssssssssssssssssssssssssssssss', host: 'http://livekit:7880', publicUrl: 'wss://livekit.example' }, isProduction: false },
}));

const mockCreateRoom = vi.fn().mockResolvedValue({});
const mockListParticipants = vi.fn().mockResolvedValue([]);
vi.mock('livekit-server-sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('livekit-server-sdk')>();
  return {
    ...actual,
    RoomServiceClient: vi.fn().mockImplementation(() => ({
      createRoom: mockCreateRoom,
      listParticipants: mockListParticipants,
    })),
  };
});

import { POST } from '../route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

describe('POST /api/v1/livekit/lounge/token', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateRoom.mockResolvedValue({});
    mockListParticipants.mockResolvedValue([]);
  });

  it('미인증 401', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const req = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({ classId: 'c1' }) });
    const res = await POST(req);
    expect(res.status).toBe(401);
  });

  it('수강 안 함 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue(null);
    const req = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({ classId: 'c1' }) });
    const res = await POST(req);
    expect(res.status).toBe(403);
  });

  it('정상 — token + roomName 반환', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'u1', name: 'Alice', loungeCharacter: 'char-03', loungeColorHue: 120 } as never);
    const req = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({ classId: 'c1' }) });
    const res = await POST(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.token).toBeTruthy();
    expect(json.data.roomName).toBe('class-c1-lounge');
    expect(json.data.serverUrl).toBeTruthy();
    expect(json.data.loungeCharacter).toBe('char-03');
    expect(json.data.loungeColorHue).toBe(120);
  });

  it('100명 정원 초과 503', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1' } } as never);
    vi.mocked(prisma.enrollment.findUnique).mockResolvedValue({ role: 'STUDENT' } as never);
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: 'u1', name: 'Alice', loungeCharacter: 'doux', loungeColorHue: 0 } as never);
    mockListParticipants.mockResolvedValue(new Array(100).fill({ identity: 'p' }));
    const req = new NextRequest('http://t', { method: 'POST', body: JSON.stringify({ classId: 'c1' }) });
    const res = await POST(req);
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.error.code).toBe('CAPACITY_FULL');
  });
});
