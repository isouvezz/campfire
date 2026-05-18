import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    $queryRaw: vi.fn(),
    user: { count: vi.fn() },
  },
}));
vi.mock('@/lib/env', () => ({
  env: {
    livekit: {
      apiKey: () => 'k',
      apiSecret: () => 'sssssssssssssssssssssssssssssssssss',
      host: 'http://livekit:7880',
      publicUrl: 'wss://livekit.example',
    },
  },
}));

const mockListRooms = vi.fn();
vi.mock('livekit-server-sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('livekit-server-sdk')>();
  return {
    ...actual,
    RoomServiceClient: vi.fn().mockImplementation(() => ({
      listRooms: mockListRooms,
    })),
  };
});

import { GET } from './route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

describe('GET /api/v1/admin/monitoring', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockListRooms.mockResolvedValue([]);
    vi.mocked(prisma.$queryRaw).mockResolvedValue([] as never);
    vi.mocked(prisma.user.count).mockResolvedValue(0 as never);
  });

  it('미인증 401', async () => {
    vi.mocked(auth).mockResolvedValue(null as never);
    const req = new NextRequest('http://t');
    const res = await GET(req);
    expect(res.status).toBe(401);
  });

  it('비-admin 403', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } } as never);
    const req = new NextRequest('http://t');
    const res = await GET(req);
    expect(res.status).toBe(403);
  });

  it('admin 200 — 응답 shape 검증', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.$queryRaw).mockResolvedValue([
      {
        classId: 'c1',
        className: 'Class A',
        activeUserCount: 5,
        chatActiveCount: 3,
        voiceActiveCount: 1,
        loungeActiveCount: 1,
        videoActiveCount: 0,
      },
    ] as never);
    vi.mocked(prisma.user.count).mockResolvedValue(12 as never);
    mockListRooms.mockResolvedValue([
      { name: 'class-c1', numParticipants: 4 },
      { name: 'class-c1-lounge', numParticipants: 2 },
    ]);

    const req = new NextRequest('http://t');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.data).toMatchObject({
      classes: expect.any(Array),
      totalActiveUsers: 12,
      liveRooms: expect.any(Array),
      capturedAt: expect.any(String),
    });
    expect(json.data.classes[0]).toMatchObject({
      classId: 'c1',
      className: 'Class A',
      activeUserCount: 5,
      chatActiveCount: 3,
      voiceActiveCount: 1,
      loungeActiveCount: 1,
      videoActiveCount: 0,
    });
    // capturedAt parsable as date
    expect(Number.isNaN(Date.parse(json.data.capturedAt))).toBe(false);
  });

  it('classes — dwell 0인 클래스도 포함 (LEFT JOIN으로 zero count row)', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    vi.mocked(prisma.$queryRaw).mockResolvedValue([
      {
        classId: 'c1',
        className: 'Class A',
        activeUserCount: 0,
        chatActiveCount: 0,
        voiceActiveCount: 0,
        loungeActiveCount: 0,
        videoActiveCount: 0,
      },
    ] as never);

    const req = new NextRequest('http://t');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.classes).toHaveLength(1);
    expect(json.data.classes[0].activeUserCount).toBe(0);
  });

  it('LiveKit 실패 시 liveRooms 빈 배열 + 200 graceful', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    mockListRooms.mockRejectedValue(new Error('livekit unreachable'));

    const req = new NextRequest('http://t');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.liveRooms).toEqual([]);
  });

  it('liveRooms — class- prefix 없는 룸은 제외', async () => {
    vi.mocked(auth).mockResolvedValue({ user: { id: 'admin1', role: 'ADMIN' } } as never);
    mockListRooms.mockResolvedValue([
      { name: 'class-c1', numParticipants: 3 },
      { name: 'class-c2-lounge', numParticipants: 2 },
      { name: 'dm-u1-u2', numParticipants: 2 }, // non-class
      { name: 'random-room', numParticipants: 1 }, // non-class
    ]);

    const req = new NextRequest('http://t');
    const res = await GET(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.liveRooms).toHaveLength(2);
    expect(json.data.liveRooms).toEqual(
      expect.arrayContaining([
        { name: 'class-c1', kind: 'video', classId: 'c1', participantCount: 3 },
        { name: 'class-c2-lounge', kind: 'lounge', classId: 'c2', participantCount: 2 },
      ]),
    );
  });
});
