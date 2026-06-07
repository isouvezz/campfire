import { describe, it, expect, vi } from 'vitest';
import { canAccessChannelContent, canManageChannelMeta } from './channel-access';

function makePrisma(channel: { isPrivate: boolean; allowManagerBypass?: boolean; isArchived?: boolean } | null) {
  return {
    channel: { findUnique: vi.fn().mockResolvedValue(channel) },
    channelMember: { findUnique: vi.fn().mockResolvedValue(null) },
    groupMember: { findMany: vi.fn().mockResolvedValue([]) },
    channelGroup: { findFirst: vi.fn().mockResolvedValue(null) },
  } as never;
}

describe('canAccessChannelContent — archived 차단', () => {
  it('공개 채널이라도 archived면 일반 사용자 차단', async () => {
    const ok = await canAccessChannelContent({
      prisma: makePrisma({ isPrivate: false, allowManagerBypass: true, isArchived: true }),
      channelId: 'c1', userId: 'u1', enrollment: { role: 'STUDENT' },
      channel: { isPrivate: false, allowManagerBypass: true, isArchived: true },
    });
    expect(ok).toBe(false);
  });

  it('archived면 ADMIN·매니저도 콘텐츠 접근 차단', async () => {
    const admin = await canAccessChannelContent({
      prisma: makePrisma({ isPrivate: false, allowManagerBypass: true, isArchived: true }),
      channelId: 'c1', userId: 'admin', userRole: 'ADMIN',
      channel: { isPrivate: false, allowManagerBypass: true, isArchived: true },
    });
    expect(admin).toBe(false);

    const mgr = await canAccessChannelContent({
      prisma: makePrisma({ isPrivate: true, allowManagerBypass: true, isArchived: true }),
      channelId: 'c1', userId: 'm1', enrollment: { role: 'MANAGER' },
      channel: { isPrivate: true, allowManagerBypass: true, isArchived: true },
    });
    expect(mgr).toBe(false);
  });

  it('호출자가 isArchived 미제공 시 라이브러리가 fetch해 차단', async () => {
    const prisma = makePrisma({ isPrivate: false, allowManagerBypass: true, isArchived: true });
    const ok = await canAccessChannelContent({
      prisma,
      channelId: 'c1', userId: 'u1', enrollment: { role: 'STUDENT' },
      channel: { isPrivate: false, allowManagerBypass: true }, // isArchived 누락 → re-fetch
    });
    expect(ok).toBe(false);
    expect((prisma as unknown as { channel: { findUnique: ReturnType<typeof vi.fn> } }).channel.findUnique).toHaveBeenCalled();
  });

  it('archived 아니면 공개 채널 정상 접근', async () => {
    const ok = await canAccessChannelContent({
      prisma: makePrisma({ isPrivate: false, allowManagerBypass: true, isArchived: false }),
      channelId: 'c1', userId: 'u1', enrollment: { role: 'STUDENT' },
      channel: { isPrivate: false, allowManagerBypass: true, isArchived: false },
    });
    expect(ok).toBe(true);
  });
});

describe('canManageChannelMeta — archived여도 관리 가능(복원 위해)', () => {
  it('archived 비공개 채널이라도 매니저는 메타 관리 가능', async () => {
    const ok = await canManageChannelMeta({
      prisma: makePrisma({ isPrivate: true, allowManagerBypass: true, isArchived: true }),
      channelId: 'c1', userId: 'm1', enrollment: { role: 'MANAGER' },
      channel: { isPrivate: true, allowManagerBypass: true, isArchived: true },
    });
    expect(ok).toBe(true);
  });

  it('archived 공개 채널은 메타 관리 통과', async () => {
    const ok = await canManageChannelMeta({
      prisma: makePrisma({ isPrivate: false, isArchived: true }),
      channelId: 'c1', userId: 'u1', enrollment: { role: 'STUDENT' },
      channel: { isPrivate: false, isArchived: true },
    });
    expect(ok).toBe(true);
  });
});
