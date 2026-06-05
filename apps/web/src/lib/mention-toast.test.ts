import { describe, it, expect } from 'vitest';
import { shouldNotifyMention, notificationTarget } from './mention-toast';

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
      currentUserId: 'me', activeChannelId: 'other', isDnd: false, level: 'NONE',
    })).toBe(false);
  });

  it('level 미지정이면 기존 동작(멘션 true)', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['me'] },
      currentUserId: 'me', activeChannelId: 'other', isDnd: false,
    })).toBe(true);
  });

  it('ALL 레벨: 멘션 아니어도 true', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['someone-else'] },
      currentUserId: 'me', activeChannelId: 'other', isDnd: false, level: 'ALL',
    })).toBe(true);
  });

  it('ALL이어도 보고 있는 그 채널 + 포커스면 억제', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['x'] },
      currentUserId: 'me', activeChannelId: 'c1', isDnd: false, isActivelyViewing: true, level: 'ALL',
    })).toBe(false);
  });

  it('NONE 레벨: 멘션이어도 false', () => {
    expect(shouldNotifyMention({
      payload: { ...base, mentionedUserIds: ['me'] },
      currentUserId: 'me', activeChannelId: 'other', isDnd: false, level: 'NONE',
    })).toBe(false);
  });
});

describe('notificationTarget', () => {
  it('다른 클래스 채널: payload.classId로 올바른 클래스 chat 경로(활성 클래스 무시)', () => {
    // 활성 클래스는 classA인데 알림은 classB 채널 것 → classB로 가야 함(과거 버그: classA/dm으로 갔음)
    const { url, isDm } = notificationTarget({
      channelId: 'chB', classId: 'classB', isDirectMessage: false,
      knownChannel: null, activeClassId: 'classA',
    });
    expect(url).toBe('/c/classB/chat/chB');
    expect(isDm).toBe(false);
  });

  it('payload.classId 없으면(구버전) 로드된 채널의 classId fallback', () => {
    const { url } = notificationTarget({
      channelId: 'ch1', isDirectMessage: false,
      knownChannel: { classId: 'classA', type: 'TEXT' }, activeClassId: 'classA',
    });
    expect(url).toBe('/c/classA/chat/ch1');
  });

  it('DM: classId 있으면 인-클래스 dm 경로', () => {
    const { url, isDm } = notificationTarget({
      channelId: 'dm1', classId: 'classB', isDirectMessage: true,
      knownChannel: null, activeClassId: 'classA',
    });
    expect(url).toBe('/c/classB/dm/dm1');
    expect(isDm).toBe(true);
  });

  it('DM이고 classId 전무하면 글로벌 dm 경로', () => {
    const { url } = notificationTarget({
      channelId: 'dm1', classId: null, isDirectMessage: true,
      knownChannel: null, activeClassId: null,
    });
    expect(url).toBe('/dm/dm1');
  });
});
