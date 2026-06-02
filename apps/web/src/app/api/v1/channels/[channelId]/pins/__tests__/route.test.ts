import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockAuth, mockPrisma, mockCanAccess, mockIsDmParticipant } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    channel: { findUnique: vi.fn() },
    enrollment: { findUnique: vi.fn() },
    message: { findMany: vi.fn() },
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
function req() { return new Request('http://localhost/api/v1/channels/ch-1/pins'); }

describe('GET /api/v1/channels/:channelId/pins — DM 접근', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u-1', role: 'STUDENT' } });
    mockCanAccess.mockResolvedValue(true);
    mockPrisma.message.findMany.mockResolvedValue([]);
  });

  it('DM 참가자는 classId enrollment 없어도 핀 목록 조회 가능(200)', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'cls-other', isPrivate: true, type: 'DM', name: 'dm:u-1:u-2' });
    mockIsDmParticipant.mockReturnValue(true);
    mockPrisma.enrollment.findUnique.mockResolvedValue(null);

    const res = await GET(req(), ctx());
    expect(res.status).toBe(200);
    expect(mockPrisma.enrollment.findUnique).not.toHaveBeenCalled();
  });

  it('DM 비참가자는 403', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'cls-other', isPrivate: true, type: 'DM', name: 'dm:u-2:u-3' });
    mockIsDmParticipant.mockReturnValue(false);

    const res = await GET(req(), ctx());
    expect(res.status).toBe(403);
  });

  it('일반 채널 미등록은 여전히 403(회귀 가드)', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ classId: 'cls-1', isPrivate: false, type: 'TEXT', name: 'general' });
    mockPrisma.enrollment.findUnique.mockResolvedValue(null);

    const res = await GET(req(), ctx());
    expect(res.status).toBe(403);
    expect(mockIsDmParticipant).not.toHaveBeenCalled();
  });
});
