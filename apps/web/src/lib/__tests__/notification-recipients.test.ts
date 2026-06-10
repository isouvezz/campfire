import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    message: { findMany: vi.fn() },
    channel: { findUnique: vi.fn() },
    channelMember: { findMany: vi.fn() },
    groupMember: { findMany: vi.fn() },
  },
}));

vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }));

import { computeRootMentionFollowers, computeThreadReplyRecipients } from '../notification-recipients';

describe('computeRootMentionFollowers (케이스1: root 멘션 팔로워)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockPrisma.groupMember.findMany.mockResolvedValue([]);
  });

  it('root @user 멘션 → 해당 사용자, 답글 작성자 본인 제외', async () => {
    const followers = await computeRootMentionFollowers(
      [{ type: 'user', userId: 'u-2' }, { type: 'user', userId: 'author' }],
      'author',
    );
    expect(followers).toEqual(['u-2']);
    expect(mockPrisma.groupMember.findMany).not.toHaveBeenCalled();
  });

  it('root @group 멘션 → 그룹 멤버로 확장(본인 제외)', async () => {
    mockPrisma.groupMember.findMany.mockResolvedValue([
      { userId: 'm-1' }, { userId: 'm-2' }, { userId: 'author' },
    ]);
    const followers = await computeRootMentionFollowers(
      [{ type: 'group', groupId: 'g-1' }],
      'author',
    );
    expect(mockPrisma.groupMember.findMany).toHaveBeenCalledWith({
      where: { groupId: { in: ['g-1'] } },
      select: { userId: true },
    });
    expect(followers.sort()).toEqual(['m-1', 'm-2']);
  });

  it('@all은 mentions JSON에 없으므로(flag만 존재) 자연 제외 — 빈 mentions면 빈 배열', async () => {
    // @all 멘션 메시지는 message.mentions에 group/user 엔트리를 남기지 않는다.
    expect(await computeRootMentionFollowers([], 'author')).toEqual([]);
    expect(await computeRootMentionFollowers(null, 'author')).toEqual([]);
  });

  it('user+group 혼합 중복 제거', async () => {
    mockPrisma.groupMember.findMany.mockResolvedValue([{ userId: 'u-2' }, { userId: 'm-1' }]);
    const followers = await computeRootMentionFollowers(
      [{ type: 'user', userId: 'u-2' }, { type: 'group', groupId: 'g-1' }],
      'author',
    );
    expect(followers.sort()).toEqual(['m-1', 'u-2']);
  });
});

describe('computeThreadReplyRecipients (extraCandidateIds union)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockPrisma.channel.findUnique.mockResolvedValue({ isPrivate: false });
  });

  it('parent 작성자/답글러 + extraCandidateIds(root 팔로워) union, 본인 제외', async () => {
    mockPrisma.message.findMany.mockResolvedValue([{ userId: 'author' }, { userId: 'replier' }]);
    const recipients = await computeThreadReplyRecipients('parent-1', 'me', 'ch-1', ['follower-1', 'me']);
    expect(recipients.sort()).toEqual(['author', 'follower-1', 'replier']);
  });

  it('사적 채널이면 union 결과 전체를 현재 멤버로 필터(팔로워 포함)', async () => {
    mockPrisma.channel.findUnique.mockResolvedValue({ isPrivate: true });
    mockPrisma.message.findMany.mockResolvedValue([{ userId: 'author' }]);
    mockPrisma.channelMember.findMany.mockResolvedValue([{ userId: 'author' }]); // follower-1은 비멤버
    const recipients = await computeThreadReplyRecipients('parent-1', 'me', 'ch-1', ['follower-1']);
    expect(recipients).toEqual(['author']);
  });
});
