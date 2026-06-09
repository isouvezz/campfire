import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    channel: { findMany: vi.fn() },
    enrollment: { findMany: vi.fn() },
    channelMember: { findMany: vi.fn() },
    voiceParticipant: { findMany: vi.fn() },
  },
}));

import { GET } from './route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const asMock = (f: unknown) => f as ReturnType<typeof vi.fn>;
function req(qs: string) { return new Request(`http://localhost/api/v1/voice/participants${qs}`); }

beforeEach(() => {
  vi.clearAllMocks();
  asMock(auth).mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
  asMock(prisma.enrollment.findMany).mockResolvedValue([{ classId: 'cls-1', role: 'STUDENT' }]);
  asMock(prisma.channelMember.findMany).mockResolvedValue([]);
  asMock(prisma.voiceParticipant.findMany).mockResolvedValue([]);
});

describe('GET /api/v1/voice/participants — 배치', () => {
  it('미인증 → 401', async () => {
    asMock(auth).mockResolvedValue(null);
    expect((await GET(req('?ids=a'))).status).toBe(401);
  });

  it('ids 없으면 빈 객체', async () => {
    const json = await (await GET(req(''))).json();
    expect(json.data).toEqual({});
    expect(prisma.channel.findMany).not.toHaveBeenCalled();
  });

  it('공개 voice 채널 참가자를 channelId별로 묶어 반환', async () => {
    asMock(prisma.channel.findMany).mockResolvedValue([
      { id: 'a', classId: 'cls-1', isPrivate: false },
      { id: 'b', classId: 'cls-1', isPrivate: false },
    ]);
    asMock(prisma.voiceParticipant.findMany).mockResolvedValue([
      { channelId: 'a', joinedAt: new Date('2026-01-01T00:00:00Z'), user: { id: 'u2', name: '둘', avatarUrl: null } },
      { channelId: 'b', joinedAt: new Date('2026-01-01T00:01:00Z'), user: { id: 'u3', name: '셋', avatarUrl: null } },
    ]);
    const json = await (await GET(req('?ids=a,b'))).json();
    expect(Object.keys(json.data).sort()).toEqual(['a', 'b']);
    expect(json.data.a).toHaveLength(1);
    expect(json.data.a[0]).toMatchObject({ userId: 'u2', userName: '둘' });
    expect(json.data.b[0]).toMatchObject({ userId: 'u3' });
  });

  it('비공개 채널 + 비멤버 → 결과에서 제외', async () => {
    asMock(prisma.channel.findMany).mockResolvedValue([{ id: 'pv', classId: 'cls-1', isPrivate: true }]);
    asMock(prisma.channelMember.findMany).mockResolvedValue([]); // 멤버 아님
    const json = await (await GET(req('?ids=pv'))).json();
    expect(json.data.pv).toBeUndefined();
  });

  it('비공개 채널 + 멤버 → 포함(빈 배열)', async () => {
    asMock(prisma.channel.findMany).mockResolvedValue([{ id: 'pv', classId: 'cls-1', isPrivate: true }]);
    asMock(prisma.channelMember.findMany).mockResolvedValue([{ channelId: 'pv' }]);
    const json = await (await GET(req('?ids=pv'))).json();
    expect(json.data.pv).toEqual([]);
  });

  it('미enroll 클래스 채널 → 제외', async () => {
    asMock(prisma.channel.findMany).mockResolvedValue([{ id: 'x', classId: 'cls-OTHER', isPrivate: false }]);
    asMock(prisma.enrollment.findMany).mockResolvedValue([]); // cls-OTHER 미enroll
    const json = await (await GET(req('?ids=x'))).json();
    expect(json.data.x).toBeUndefined();
  });

  it('ADMIN은 미enroll·비공개여도 접근', async () => {
    asMock(auth).mockResolvedValue({ user: { id: 'admin', role: 'ADMIN' } });
    asMock(prisma.enrollment.findMany).mockResolvedValue([]);
    asMock(prisma.channel.findMany).mockResolvedValue([{ id: 'pv', classId: 'cls-1', isPrivate: true }]);
    const json = await (await GET(req('?ids=pv'))).json();
    expect(json.data.pv).toEqual([]);
    expect(prisma.channelMember.findMany).not.toHaveBeenCalled(); // admin은 멤버십 쿼리 생략
  });
});
