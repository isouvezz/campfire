import { describe, expect, it } from 'vitest';
import { buildThreadItems, type ThreadAggRow } from '../activity-threads';

const rows: ThreadAggRow[] = [
  { rootId: 'm-1', channelId: 'c-1', channelName: '일반', rootUserId: 'u-1', rootUserName: '영희',
    rootContent: '회의', rootCreatedAt: new Date('2026-06-08T00:00:00Z'),
    replyCount: 2, lastReplyAt: new Date('2026-06-08T05:00:00Z'),
    participants: [{ id: 'u-1', name: '영희', avatarUrl: null }], unread: true,
    unreadNotificationIds: ['n-1', 'n-2'] },
  { rootId: 'm-2', channelId: 'c-1', channelName: '일반', rootUserId: 'u-2', rootUserName: '철수',
    rootContent: '공지', rootCreatedAt: new Date('2026-06-08T01:00:00Z'),
    replyCount: 1, lastReplyAt: new Date('2026-06-08T03:00:00Z'),
    participants: [{ id: 'u-2', name: '철수', avatarUrl: null }], unread: false,
    unreadNotificationIds: [] },
];

describe('buildThreadItems', () => {
  it('lastReplyAt desc 정렬 + ThreadApiItem 형태', () => {
    const { items } = buildThreadItems(rows, 10);
    expect(items.map((i) => i.rootId)).toEqual(['m-1', 'm-2']);
    expect(items[0]).toMatchObject({ rootId: 'm-1', replyCount: 2, unread: true, lastReplyAt: '2026-06-08T05:00:00.000Z' });
    expect(items[0]!.root).toMatchObject({ id: 'm-1', userId: 'u-1', userName: '영희', content: '회의' });
  });
  it('unreadNotificationIds 전달', () => {
    const { items } = buildThreadItems(rows, 10);
    expect(items[0]!.unreadNotificationIds).toEqual(['n-1', 'n-2']);
    expect(items[1]!.unreadNotificationIds).toEqual([]);
  });
  it('limit 초과 시 자르고 nextCursor=마지막 항목 lastReplyAt', () => {
    const { items, nextCursor } = buildThreadItems(rows, 1);
    expect(items).toHaveLength(1);
    expect(items[0]!.rootId).toBe('m-1');
    expect(nextCursor).toBe('2026-06-08T05:00:00.000Z');
  });
  it('limit 이하면 nextCursor null', () => {
    expect(buildThreadItems(rows, 10).nextCursor).toBeNull();
  });
});
