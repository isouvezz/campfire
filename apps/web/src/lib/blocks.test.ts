import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: { userBlock: { findMany: vi.fn() } } }));

import { prisma } from '@/lib/prisma';
import { getBlockedUserIds, isBlockedBy } from './blocks';

describe('getBlockedUserIds', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('blockedId 배열을 반환한다', async () => {
    vi.mocked(prisma.userBlock.findMany).mockResolvedValue(
      [{ blockedId: 'a' }, { blockedId: 'b' }] as never,
    );
    expect(await getBlockedUserIds('u1')).toEqual(['a', 'b']);
  });

  it('blockerId가 비면 빈 배열을 반환하고 DB를 조회하지 않는다', async () => {
    expect(await getBlockedUserIds('')).toEqual([]);
    expect(prisma.userBlock.findMany).not.toHaveBeenCalled();
  });

  it('findMany에 where/select 인자를 올바르게 전달한다', async () => {
    vi.mocked(prisma.userBlock.findMany).mockResolvedValue([] as never);
    await getBlockedUserIds('u1');
    expect(prisma.userBlock.findMany).toHaveBeenCalledWith({
      where: { blockerId: 'u1' },
      select: { blockedId: true },
    });
  });
});

describe('isBlockedBy', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('차단 목록에 있으면 true', async () => {
    vi.mocked(prisma.userBlock.findMany).mockResolvedValue([{ blockedId: 'sender' }] as never);
    expect(await isBlockedBy('recipient', 'sender')).toBe(true);
  });

  it('차단 목록에 없으면 false', async () => {
    vi.mocked(prisma.userBlock.findMany).mockResolvedValue([{ blockedId: 'other' }] as never);
    expect(await isBlockedBy('recipient', 'sender')).toBe(false);
  });

  it('인자가 비면 false', async () => {
    expect(await isBlockedBy('', 'sender')).toBe(false);
    expect(await isBlockedBy('recipient', '')).toBe(false);
    expect(prisma.userBlock.findMany).not.toHaveBeenCalled();
  });
});
