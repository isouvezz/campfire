import { describe, expect, it } from 'vitest';
import {
  normalizeMention,
  normalizeDm,
  normalizeThread,
  mergeActivityItems,
  activityDedupeKey,
  filterUnread,
  resolveDetailKind,
} from '../activity';

const mentionApi = {
  id: 'msg-1', kind: 'user' as const, channelId: 'ch-1', channelName: '일반', classId: 'cls-1',
  channelType: 'TEXT', userId: 'u-2', userName: '철수', userAvatarUrl: null,
  content: '@나 봐줘', threadId: null, createdAt: '2026-06-08T01:00:00.000Z',
};
const threadApi = {
  rootId: 'msg-9', channelId: 'ch-1', channelName: '일반',
  root: { id: 'msg-9', userId: 'u-3', userName: '영희', content: '회의록', createdAt: '2026-06-08T00:00:00.000Z' },
  replyCount: 3, lastReplyAt: '2026-06-08T02:00:00.000Z',
  participants: [{ id: 'u-3', name: '영희', avatarUrl: null }], unread: true,
};
const dmApi = {
  channelId: 'ch-dm-1', otherUser: { id: 'u-5', name: '민수', avatarUrl: null },
  lastMessage: { id: 'm-dm-9', content: '안녕', createdAt: '2026-06-08T03:00:00.000Z' },
  lastMessageAt: '2026-06-08T03:00:00.000Z', unread: true,
};

describe('normalize', () => {
  it('멘션 정규화: type=mention, sortTime=createdAt, refMessageId 보존', () => {
    const it_ = normalizeMention(mentionApi);
    expect(it_.type).toBe('mention');
    expect(it_.sortTime).toBe(Date.parse('2026-06-08T01:00:00.000Z'));
    expect(it_).toMatchObject({ channelId: 'ch-1', refMessageId: 'msg-1', threadId: null, unread: true });
  });
  it('멘션 정규화: channelType 보존(메타 미스 시 게이팅 폴백용)', () => {
    expect(normalizeMention(mentionApi).channelType).toBe('TEXT');
    expect(normalizeMention({ ...mentionApi, channelType: 'ANNOUNCEMENT' }).channelType).toBe('ANNOUNCEMENT');
  });
  it('그룹멘션 isRead=true면 unread=false, notificationId 보존', () => {
    const grp = { ...mentionApi, kind: 'group' as const, notificationId: 'n-1', isRead: true };
    expect(normalizeMention(grp).unread).toBe(false);
    expect(normalizeMention({ ...grp, isRead: false }).unread).toBe(true);
    expect(normalizeMention(grp).notificationId).toBe('n-1');
  });
  it('유저멘션 isRead 없음 → unread=true (safe fallback)', () => {
    expect(normalizeMention(mentionApi).unread).toBe(true);
  });
  it('유저멘션 isRead=true → unread=false', () => {
    const m = { ...mentionApi, notificationId: 'n-u1', isRead: true };
    expect(normalizeMention(m).unread).toBe(false);
    expect(normalizeMention(m).notificationId).toBe('n-u1');
  });
  it('유저멘션 isRead=false → unread=true', () => {
    const m = { ...mentionApi, notificationId: 'n-u2', isRead: false };
    expect(normalizeMention(m).unread).toBe(true);
  });
  it('스레드 unreadNotificationIds 전달', () => {
    const t = { ...threadApi, unreadNotificationIds: ['n1', 'n2'] };
    expect(normalizeThread(t).unreadNotificationIds).toEqual(['n1', 'n2']);
  });
  it('스레드 unreadNotificationIds 없으면 빈 배열', () => {
    expect(normalizeThread(threadApi).unreadNotificationIds).toEqual([]);
  });
  it('스레드 정규화: type=thread, sortTime=lastReplyAt', () => {
    const it_ = normalizeThread(threadApi);
    expect(it_.type).toBe('thread');
    expect(it_.sortTime).toBe(Date.parse('2026-06-08T02:00:00.000Z'));
    expect(it_).toMatchObject({ rootId: 'msg-9', replyCount: 3, unread: true });
  });
  it('DM 정규화: type=dm, sortTime=lastMessageAt', () => {
    const it_ = normalizeDm(dmApi);
    expect(it_.type).toBe('dm');
    expect(it_.sortTime).toBe(Date.parse('2026-06-08T03:00:00.000Z'));
    expect(it_).toMatchObject({ channelId: 'ch-dm-1', unread: true });
    // 허브 DM 읽음 영속화(POST /channels/:id/read)에 쓰는 마지막 메시지 id 매핑.
    expect(it_.lastMessageId).toBe('m-dm-9');
  });
  it('DM 정규화: 메시지 없으면 lastMessageId=null', () => {
    const it_ = normalizeDm({ ...dmApi, lastMessage: null });
    expect(it_.lastMessageId).toBeNull();
    expect(it_.lastMessageContent).toBe('');
  });
});

describe('mergeActivityItems', () => {
  it('여러 소스를 sortTime desc로 병합', () => {
    const merged = mergeActivityItems([
      [normalizeMention(mentionApi)],
      [normalizeThread(threadApi)],
      [normalizeDm(dmApi)],
    ]);
    expect(merged.map((m) => m.type)).toEqual(['dm', 'thread', 'mention']);
  });
  it('같은 (type,refId)는 한 번만 — dedupe', () => {
    const a = normalizeThread(threadApi);
    const merged = mergeActivityItems([[a], [a]]);
    expect(merged).toHaveLength(1);
  });
  it('스레드와 그 루트의 멘션이 겹치면 스레드 우선(멘션 제거)', () => {
    const mentionOnRoot = normalizeMention({ ...mentionApi, id: 'msg-9', threadId: null });
    const thread = normalizeThread(threadApi);
    const merged = mergeActivityItems([[mentionOnRoot], [thread]]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.type).toBe('thread');
  });
});

describe('activityDedupeKey', () => {
  it('타입+참조 식별자로 키 생성', () => {
    expect(activityDedupeKey(normalizeThread(threadApi))).toBe('thread:msg-9');
    expect(activityDedupeKey(normalizeMention(mentionApi))).toBe('mention:msg-1');
    expect(activityDedupeKey(normalizeDm(dmApi))).toBe('dm:ch-dm-1');
  });
});

describe('filterUnread', () => {
  it('unreadOnly=true면 unread 항목만', () => {
    const readMention = normalizeMention({ ...mentionApi, kind: 'group', notificationId: 'n', isRead: true });
    const items = [normalizeThread(threadApi), readMention];
    expect(filterUnread(items, true).map((i) => i.type)).toEqual(['thread']);
    expect(filterUnread(items, false)).toHaveLength(2);
  });

  it('keepKeys에 든 키는 unread=false여도 유지(세션 스냅샷, L5)', () => {
    const readMention = normalizeMention({ ...mentionApi, kind: 'group', notificationId: 'n', isRead: true });
    const items = [normalizeThread(threadApi), readMention];
    const keep = new Set([activityDedupeKey(readMention)]);
    // 읽음 처리된 멘션도 스냅샷에 있으면 살아남음 → thread(unread) + mention(read but kept)
    expect(filterUnread(items, true, keep).map((i) => i.type).sort()).toEqual(['mention', 'thread']);
    // 스냅샷에 없으면 기존대로 unread만
    expect(filterUnread(items, true, new Set()).map((i) => i.type)).toEqual(['thread']);
  });
});

describe('resolveDetailKind', () => {
  it('thread → thread(rootId)', () => {
    expect(resolveDetailKind(normalizeThread(threadApi))).toEqual({ kind: 'thread', threadRootId: 'msg-9' });
  });
  it('mention(threadId 있음) → channel(channelId, threadId)', () => {
    const m = normalizeMention({ ...mentionApi, threadId: 'msg-9' });
    expect(resolveDetailKind(m)).toEqual({ kind: 'channel', channelId: 'ch-1', messageId: 'msg-9' });
  });
  it('mention(threadId 없음) → channel(channelId, refMessageId)', () => {
    expect(resolveDetailKind(normalizeMention(mentionApi))).toEqual({ kind: 'channel', channelId: 'ch-1', messageId: 'msg-1' });
  });
  it('dm → dm(channelId)', () => {
    expect(resolveDetailKind(normalizeDm(dmApi))).toEqual({ kind: 'dm', dmChannelId: 'ch-dm-1' });
  });
});
