import { describe, it, expect, vi } from 'vitest';
import { canAccessChannelContent, canManageChannelMeta, resolveChannelAccessBatch } from './channel-access';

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

// ── 배치 리졸버 ── (per-channel canManageChannelMeta/canAccessChannelContent와 동일 의미 검증)
function makeBatchPrisma(opts: { memberChannelIds?: string[]; userGroupIds?: string[]; groupChannelIds?: string[] } = {}) {
  return {
    channelMember: { findMany: vi.fn().mockResolvedValue((opts.memberChannelIds ?? []).map((channelId) => ({ channelId }))) },
    groupMember: { findMany: vi.fn().mockResolvedValue((opts.userGroupIds ?? []).map((groupId) => ({ groupId }))) },
    channelGroup: { findMany: vi.fn().mockResolvedValue((opts.groupChannelIds ?? []).map((channelId) => ({ channelId }))) },
  };
}

describe('resolveChannelAccessBatch', () => {
  it('공개 채널 → 둘 다 true, 비공개 없으면 쿼리 0회', async () => {
    const prisma = makeBatchPrisma();
    const r = await resolveChannelAccessBatch(
      { prisma: prisma as never, userId: 'u1', enrollment: { role: 'STUDENT' } },
      [{ id: 'pub', isPrivate: false, isArchived: false }],
    );
    expect(r.get('pub')).toEqual({ canManage: true, canAccess: true });
    expect(prisma.channelMember.findMany).not.toHaveBeenCalled();
    expect(prisma.groupMember.findMany).not.toHaveBeenCalled();
  });

  it('공개 + archived → 노출은 되나 콘텐츠 차단', async () => {
    const r = await resolveChannelAccessBatch(
      { prisma: makeBatchPrisma() as never, userId: 'u1', enrollment: { role: 'STUDENT' } },
      [{ id: 'pa', isPrivate: false, isArchived: true }],
    );
    expect(r.get('pa')).toEqual({ canManage: true, canAccess: false });
  });

  it('비공개 + ADMIN → 둘 다 true, explicit 쿼리 생략', async () => {
    const prisma = makeBatchPrisma();
    const r = await resolveChannelAccessBatch(
      { prisma: prisma as never, userId: 'admin', userRole: 'ADMIN' },
      [{ id: 'pv', isPrivate: true, isArchived: false }],
    );
    expect(r.get('pv')).toEqual({ canManage: true, canAccess: true });
    expect(prisma.channelMember.findMany).not.toHaveBeenCalled();
  });

  it('비공개 + 매니저 + bypass ON → 노출·콘텐츠 모두', async () => {
    const r = await resolveChannelAccessBatch(
      { prisma: makeBatchPrisma() as never, userId: 'm1', enrollment: { role: 'MANAGER' } },
      [{ id: 'pv', isPrivate: true, allowManagerBypass: true, isArchived: false }],
    );
    expect(r.get('pv')).toEqual({ canManage: true, canAccess: true });
  });

  it('비공개 + 매니저 + bypass OFF + 비멤버 → 노출되나 콘텐츠 차단', async () => {
    const r = await resolveChannelAccessBatch(
      { prisma: makeBatchPrisma() as never, userId: 'm1', enrollment: { role: 'MANAGER' } },
      [{ id: 'pv', isPrivate: true, allowManagerBypass: false, isArchived: false }],
    );
    expect(r.get('pv')).toEqual({ canManage: true, canAccess: false });
  });

  it('비공개 + 채널 멤버 → 둘 다 true', async () => {
    const r = await resolveChannelAccessBatch(
      { prisma: makeBatchPrisma({ memberChannelIds: ['pv'] }) as never, userId: 'u1', enrollment: { role: 'STUDENT' } },
      [{ id: 'pv', isPrivate: true, isArchived: false }],
    );
    expect(r.get('pv')).toEqual({ canManage: true, canAccess: true });
  });

  it('비공개 + 그룹 접근 → 둘 다 true', async () => {
    const r = await resolveChannelAccessBatch(
      { prisma: makeBatchPrisma({ userGroupIds: ['g1'], groupChannelIds: ['pv'] }) as never, userId: 'u1', enrollment: { role: 'STUDENT' } },
      [{ id: 'pv', isPrivate: true, isArchived: false }],
    );
    expect(r.get('pv')).toEqual({ canManage: true, canAccess: true });
  });

  it('비공개 + 멤버·그룹 아님 → 둘 다 false(목록에서도 숨김)', async () => {
    const r = await resolveChannelAccessBatch(
      { prisma: makeBatchPrisma() as never, userId: 'u1', enrollment: { role: 'STUDENT' } },
      [{ id: 'pv', isPrivate: true, isArchived: false }],
    );
    expect(r.get('pv')).toEqual({ canManage: false, canAccess: false });
  });

  it('비공개 다수여도 쿼리는 채널당이 아니라 배치(member·group 각 1회)', async () => {
    const prisma = makeBatchPrisma({ memberChannelIds: ['a'], userGroupIds: ['g1'], groupChannelIds: ['b'] });
    const r = await resolveChannelAccessBatch(
      { prisma: prisma as never, userId: 'u1', enrollment: { role: 'STUDENT' } },
      [{ id: 'a', isPrivate: true, isArchived: false }, { id: 'b', isPrivate: true, isArchived: false }, { id: 'c', isPrivate: true, isArchived: false }, { id: 'pub', isPrivate: false, isArchived: false }],
    );
    expect(prisma.channelMember.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.groupMember.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.channelGroup.findMany).toHaveBeenCalledTimes(1);
    expect(r.get('a')!.canAccess).toBe(true);  // 멤버
    expect(r.get('b')!.canAccess).toBe(true);  // 그룹
    expect(r.get('c')!.canAccess).toBe(false); // 둘 다 아님
    expect(r.get('pub')!.canAccess).toBe(true);
  });
});
