import { describe, it, expect, vi } from 'vitest';
import { resolveSubscribedChannelIds } from './subscription.js';

const isDmParticipant = (name: string, userId: string) => name.includes(userId);

describe('resolveSubscribedChannelIds', () => {
  it('공개 채널 + 권한있는 비공개 + 참여 DM 포함, 권한없는 비공개 제외', async () => {
    const prisma = {
      enrollment: {
        findMany: vi.fn().mockResolvedValue([{ classId: 'c1', role: 'STUDENT' }]),
      },
      channel: {
        findMany: vi
          .fn()
          .mockResolvedValueOnce([
            { id: 'pub', isPrivate: false },
            { id: 'priv-ok', isPrivate: true },
            { id: 'priv-no', isPrivate: true },
          ])
          .mockResolvedValueOnce([
            { id: 'dm1', name: 'dm:userA:userB' },
          ]),
      },
    } as never;

    const canAccess = vi.fn(async ({ channelId }: { channelId: string }) => channelId === 'priv-ok');

    const ids = await resolveSubscribedChannelIds(prisma, 'userA', 'STUDENT', canAccess, isDmParticipant);

    expect(ids).toContain('pub');
    expect(ids).toContain('priv-ok');
    expect(ids).not.toContain('priv-no');
    expect(ids).toContain('dm1');
  });

  it('공개 채널은 canAccess 호출 없이 통과', async () => {
    const prisma = {
      enrollment: { findMany: vi.fn().mockResolvedValue([{ classId: 'c1', role: 'STUDENT' }]) },
      channel: {
        findMany: vi.fn()
          .mockResolvedValueOnce([{ id: 'pub', isPrivate: false }])
          .mockResolvedValueOnce([]),
      },
    } as never;
    const canAccess = vi.fn();
    const ids = await resolveSubscribedChannelIds(prisma, 'u', 'STUDENT', canAccess, isDmParticipant);
    expect(ids).toEqual(['pub']);
    expect(canAccess).not.toHaveBeenCalled();
  });

  it('name에 userId 없는 DM은 제외 (false-positive 방지)', async () => {
    const prisma = {
      enrollment: { findMany: vi.fn().mockResolvedValue([]) },
      channel: {
        findMany: vi.fn().mockResolvedValueOnce([
          { id: 'dm-mine', name: 'dm:userA:userB' },
          { id: 'dm-other', name: 'dm:userX:userY' },
        ]),
      },
    } as never;
    // enrollment 없으면 채널 루프 0회, DM findMany는 1번째 호출
    const ids = await resolveSubscribedChannelIds(prisma, 'userA', 'STUDENT', vi.fn(), isDmParticipant);
    expect(ids).toContain('dm-mine');
    expect(ids).not.toContain('dm-other');
  });

  it('비활성화(archived) 채널은 쿼리에서 제외 (where에 isArchived:false)', async () => {
    const channelFindMany = vi.fn()
      .mockResolvedValueOnce([{ id: 'pub', isPrivate: false }])
      .mockResolvedValueOnce([]);
    const prisma = {
      enrollment: { findMany: vi.fn().mockResolvedValue([{ classId: 'c1', role: 'STUDENT' }]) },
      channel: { findMany: channelFindMany },
    } as never;
    await resolveSubscribedChannelIds(prisma, 'u', 'STUDENT', vi.fn(), isDmParticipant);
    // 첫 호출(비-DM 채널 조회)의 where에 isArchived:false 포함 확인
    expect(channelFindMany.mock.calls[0]?.[0]).toMatchObject({
      where: { classId: 'c1', isArchived: false },
    });
  });

  it('중복 id 제거', async () => {
    const prisma = {
      enrollment: { findMany: vi.fn().mockResolvedValue([{ classId: 'c1', role: 'STUDENT' }]) },
      channel: {
        findMany: vi.fn()
          .mockResolvedValueOnce([{ id: 'x', isPrivate: false }])
          .mockResolvedValueOnce([{ id: 'x', name: 'dm:userA' }]),
      },
    } as never;
    const ids = await resolveSubscribedChannelIds(prisma, 'userA', 'STUDENT', vi.fn(), isDmParticipant);
    expect(ids.filter((i) => i === 'x')).toHaveLength(1);
  });
});
