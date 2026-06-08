import { describe, it, expect, vi, beforeEach } from 'vitest';
import { canAccessChannelContent, canManageChannelMeta, type ChannelAccessContext } from '../channel-access';

vi.mock('@/lib/prisma', () => ({
  prisma: {
    channel: { findUnique: vi.fn() },
    channelMember: { findUnique: vi.fn() },
    channelGroup: { findFirst: vi.fn() },
    groupMember: { findMany: vi.fn() },
  },
}));

import { prisma } from '@/lib/prisma';

const baseCtx: ChannelAccessContext = {
  channelId: 'ch1',
  userId: 'u1',
  classId: 'cls1',
  enrollment: { role: 'STUDENT' },
  userRole: 'USER',
};

function mockChannel(opts: { isPrivate: boolean; allowManagerBypass?: boolean }) {
  vi.mocked(prisma.channel.findUnique).mockResolvedValue({
    id: 'ch1', classId: 'cls1', isPrivate: opts.isPrivate,
    allowManagerBypass: opts.allowManagerBypass ?? true,
  } as never);
}

describe('canAccessChannelContent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.channelMember.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.channelGroup.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.groupMember.findMany).mockResolvedValue([]);
  });

  it('public 채널은 누구나 접근', async () => {
    mockChannel({ isPrivate: false });
    expect(await canAccessChannelContent(baseCtx)).toBe(true);
  });

  it('전역 ADMIN은 모든 비공개 채널 접근', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    expect(await canAccessChannelContent({ ...baseCtx, userRole: 'ADMIN' })).toBe(true);
  });

  it('bypass=true + INSTRUCTOR은 자동 접근 불가 (매니저 전용)', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: true });
    expect(await canAccessChannelContent({
      ...baseCtx, enrollment: { role: 'INSTRUCTOR' },
    })).toBe(false);
  });

  it('bypass=false + INSTRUCTOR 비멤버는 차단', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    expect(await canAccessChannelContent({
      ...baseCtx, enrollment: { role: 'INSTRUCTOR' },
    })).toBe(false);
  });

  it('bypass=false + INSTRUCTOR 멤버는 접근', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    vi.mocked(prisma.channelMember.findUnique).mockResolvedValue({ id: 'm1' } as never);
    expect(await canAccessChannelContent({
      ...baseCtx, enrollment: { role: 'INSTRUCTOR' },
    })).toBe(true);
  });

  it('MENTOR는 자동 우회 미적용, 멤버일 때만 접근', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: true });
    expect(await canAccessChannelContent({
      ...baseCtx, enrollment: { role: 'MENTOR' },
    })).toBe(false);
    vi.mocked(prisma.channelMember.findUnique).mockResolvedValue({ id: 'm1' } as never);
    expect(await canAccessChannelContent({
      ...baseCtx, enrollment: { role: 'MENTOR' },
    })).toBe(true);
  });

  it('STUDENT 그룹 멤버 → 접근', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: true });
    vi.mocked(prisma.groupMember.findMany).mockResolvedValue([{ groupId: 'g1' }] as never);
    vi.mocked(prisma.channelGroup.findFirst).mockResolvedValue({ channelId: 'ch1', groupId: 'g1' } as never);
    expect(await canAccessChannelContent(baseCtx)).toBe(true);
  });

  it('STUDENT 비멤버 비그룹 → 차단', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: true });
    expect(await canAccessChannelContent(baseCtx)).toBe(false);
  });

  it('채널 없음 → false', async () => {
    vi.mocked(prisma.channel.findUnique).mockResolvedValue(null);
    expect(await canAccessChannelContent(baseCtx)).toBe(false);
  });

  it('ctx.channel에 모든 필드 제공 시 channel.findUnique 호출 없음 (L7 중복 조회 제거)', async () => {
    // unread/route.ts · activity/threads/route.ts 가 ctx.channel 전달 시 재조회 생략 검증.
    // public 채널: isPrivate=false → allowManagerBypass/isArchived 있으면 단락.
    const result = await canAccessChannelContent({
      ...baseCtx,
      channel: { isPrivate: false, allowManagerBypass: true, isArchived: false },
    });
    expect(result).toBe(true);
    expect(prisma.channel.findUnique).not.toHaveBeenCalled();
  });

  it('ctx.channel 전달 시 archived 채널은 false 반환하고 findUnique 미호출', async () => {
    const result = await canAccessChannelContent({
      ...baseCtx,
      channel: { isPrivate: false, allowManagerBypass: false, isArchived: true },
    });
    expect(result).toBe(false);
    expect(prisma.channel.findUnique).not.toHaveBeenCalled();
  });
});

describe('canManageChannelMeta', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.channelMember.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.channelGroup.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.groupMember.findMany).mockResolvedValue([]);
  });

  it('bypass=false일 때 INSTRUCTOR는 메타 통제 불가 (매니저 전용)', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    expect(await canManageChannelMeta({
      ...baseCtx, enrollment: { role: 'INSTRUCTOR' },
    })).toBe(false);
  });

  it('bypass=false일 때 ASSISTANT는 메타 통제 불가 (매니저 전용)', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    expect(await canManageChannelMeta({
      ...baseCtx, enrollment: { role: 'ASSISTANT' },
    })).toBe(false);
  });

  it('bypass=false여도 MANAGER는 메타 통제 가능', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    expect(await canManageChannelMeta({
      ...baseCtx, enrollment: { role: 'MANAGER' },
    })).toBe(true);
  });

  it('MENTOR는 비멤버면 메타 접근 불가', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    expect(await canManageChannelMeta({
      ...baseCtx, enrollment: { role: 'MENTOR' },
    })).toBe(false);
  });

  it('STUDENT 그룹 멤버면 메타 read-only 접근', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    vi.mocked(prisma.groupMember.findMany).mockResolvedValue([{ groupId: 'g1' }] as never);
    vi.mocked(prisma.channelGroup.findFirst).mockResolvedValue({ channelId: 'ch1', groupId: 'g1' } as never);
    expect(await canManageChannelMeta(baseCtx)).toBe(true);
  });

  it('전역 ADMIN은 항상 메타 접근', async () => {
    mockChannel({ isPrivate: true, allowManagerBypass: false });
    expect(await canManageChannelMeta({ ...baseCtx, userRole: 'ADMIN' })).toBe(true);
  });
});
