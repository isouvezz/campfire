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

  it('보고 있는 채널 + 실제 시청 중(visible+focus) → false (이미 눈으로 봄)', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['me'] },
      currentUserId: 'me', activeChannelId: 'c1', isDnd: false, isActivelyViewing: true,
    })).toBe(false);
  });

  it('보고 있는 채널이지만 창 안 봄(최소화·포커스X) → true (슬랙식)', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['me'] },
      currentUserId: 'me', activeChannelId: 'c1', isDnd: false, isActivelyViewing: false,
    })).toBe(true);
  });

  it('isActivelyViewing 미지정(기본 false)이면 활성 채널이라도 알림(슬랙식)', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['me'] },
      currentUserId: 'me', activeChannelId: 'c1', isDnd: false,
    })).toBe(true);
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

  it('음소거 채널이면 멘션이어도 false', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['me'] },
      currentUserId: 'me', activeChannelId: 'other', isDnd: false, isMuted: true,
    })).toBe(false);
  });

  it('isMuted 미지정이면 기존 동작(멘션 true)', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['me'] },
      currentUserId: 'me', activeChannelId: 'other', isDnd: false,
    })).toBe(true);
  });
});
