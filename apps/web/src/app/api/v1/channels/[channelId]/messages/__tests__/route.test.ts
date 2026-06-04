import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const { mockAuth, mockPrisma, mockCanAccess, mockIsDmParticipant } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    channel: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn(), findMany: vi.fn() },
    message: { findMany: vi.fn() },
    userBlock: { findMany: vi.fn() },
  },
  mockCanAccess: vi.fn(),
  mockIsDmParticipant: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));
vi.mock('@/lib/permissions/channel-access', () => ({ canAccessChannelContent: mockCanAccess }));
vi.mock('@/app/api/v1/dm/_lib', () => ({ isDmParticipant: mockIsDmParticipant }));

import { GET } from '../route';
function ctx() { return { params: Promise.resolve({ channelId: 'ch-1' }) }; }
function req() { return new NextRequest('http://localhost/api/v1/channels/ch-1/messages?limit=50'); }

describe('GET /api/v1/channels/:channelId/messages — DM 접근', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'STUDENT' } });
    mockCanAccess.mockResolvedValue(true);
    mockPrisma.message.findMany.mockResolvedValue([]); // 빈 목록 → 이후 추가 쿼리 없이 200
    mockPrisma.enrollment.findMany.mockResolvedValue([]);
    mockPrisma.userBlock.findMany.mockResolvedValue([]);
  });

  it('DM 참가자는 채널 classId에 enrollment가 없어도 접근 가능(핵심 수정)', async () => {
    // DM 채널의 classId(cls-other)에 u-1은 미등록 — 과거엔 여기서 403 "Not enrolled"였음.
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'cls-other', isPrivate: true, type: 'DM', name: 'dm:u-1:u-2' });
    mockIsDmParticipant.mockReturnValue(true);
    mockPrisma.enrollment.findUnique.mockResolvedValue(null); // 미등록

    const res = await GET(req(), ctx());
    expect(res.status).toBe(200);
    // DM 경로는 enrollment 게이트를 타지 않아야 한다.
    expect(mockPrisma.enrollment.findUnique).not.toHaveBeenCalled();
    expect(mockIsDmParticipant).toHaveBeenCalledWith('dm:u-1:u-2', 'u-1');
  });

  it('DM 비참가자는 403', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'cls-other', isPrivate: true, type: 'DM', name: 'dm:u-2:u-3' });
    mockIsDmParticipant.mockReturnValue(false);

    const res = await GET(req(), ctx());
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error.message).toBe('Not a participant');
  });

  it('일반 채널은 여전히 enrollment 필요 — 미등록 시 403(회귀 가드)', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'cls-1', isPrivate: false, type: 'TEXT', name: 'general' });
    mockPrisma.enrollment.findUnique.mockResolvedValue(null);

    const res = await GET(req(), ctx());
    expect(res.status).toBe(403);
    const json = await res.json();
    expect(json.error.message).toBe('Not enrolled');
    expect(mockIsDmParticipant).not.toHaveBeenCalled();
  });
});
