import { describe, it, expect } from 'vitest';
import { shouldNotifyMention } from './mention-toast';

const base = { channelId: 'c1' };

describe('shouldNotifyMention', () => {
  it('내가 멘션된 메시지 → true', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['me'] },
      currentUserId: 'me', activeChannelId: 'other', isDnd: false,
    })).toBe(true);
  });

  it('DM 메시지 → true', () => {
    expect(shouldNotifyMention({
      payload: { ...base, isDirectMessage: true },
      currentUserId: 'me', activeChannelId: 'other', isDnd: false,
    })).toBe(true);
  });

  it('@all → true', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionsEveryone: true },
      currentUserId: 'me', activeChannelId: 'other', isDnd: false,
    })).toBe(true);
  });

  it('멘션 아님(일반 메시지) → false', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['someone-else'] },
      currentUserId: 'me', activeChannelId: 'other', isDnd: false,
    })).toBe(false);
  });

  it('지금 보고 있는 채널 → false (멘션이어도)', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['me'] },
      currentUserId: 'me', activeChannelId: 'c1', isDnd: false,
    })).toBe(false);
  });

  it('DnD면 → false (멘션이어도)', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['me'] },
      currentUserId: 'me', activeChannelId: 'other', isDnd: true,
    })).toBe(false);
  });

  it('DnD면 DM도 → false', () => {
    expect(shouldNotifyMention({
      payload: { ...base, isDirectMessage: true },
      currentUserId: 'me', activeChannelId: 'other', isDnd: true,
    })).toBe(false);
  });
});
