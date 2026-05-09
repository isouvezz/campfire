import { describe, expect, it } from 'vitest';
import {
  buildDmChannelName,
  buildDmListItem,
  computeReactivateIds,
  computeRemainingHiddenIds,
  DM_NAME_PREFIX,
  isDmParticipant,
  parseDmOtherUserId,
  unknownUserFallback,
} from './_lib';

describe('buildDmChannelName', () => {
  it('정렬된 두 userId로 "dm:{min}:{max}"를 생성한다', () => {
    expect(buildDmChannelName('alice', 'bob')).toBe('dm:alice:bob');
  });

  it('호출 순서를 바꿔도 같은 채널명이 나와 동일 두 사용자 사이의 채널 중복 생성을 막는다', () => {
    expect(buildDmChannelName('zeta', 'alpha')).toBe(buildDmChannelName('alpha', 'zeta'));
  });

  it('숫자/특수문자 ID도 문자열 정렬 결과를 그대로 반영한다', () => {
    expect(buildDmChannelName('user-2', 'user-1')).toBe('dm:user-1:user-2');
  });

  it('항상 DM_NAME_PREFIX로 시작한다 (parser invariant)', () => {
    expect(buildDmChannelName('a', 'b').startsWith(DM_NAME_PREFIX)).toBe(true);
  });
});

describe('parseDmOtherUserId', () => {
  it('정상 채널명에서 currentUser가 아닌 상대 ID를 뽑는다', () => {
    expect(parseDmOtherUserId('dm:alice:bob', 'alice')).toBe('bob');
    expect(parseDmOtherUserId('dm:alice:bob', 'bob')).toBe('alice');
  });

  it('"dm:" prefix가 없으면 null', () => {
    expect(parseDmOtherUserId('alice:bob', 'alice')).toBeNull();
    expect(parseDmOtherUserId('chat:alice:bob', 'alice')).toBeNull();
  });

  it("토큰이 3개가 아니면 null (콜론 누락 또는 셋 이상의 ID)", () => {
    expect(parseDmOtherUserId('dm:alice', 'alice')).toBeNull();
    expect(parseDmOtherUserId('dm:alice:bob:carol', 'alice')).toBeNull();
  });

  it('currentUser가 채널에 포함되지 않으면 null (권한 없음 신호)', () => {
    expect(parseDmOtherUserId('dm:alice:bob', 'carol')).toBeNull();
  });

  it('자기 자신만 두 번 들어간 비정상 채널은 null', () => {
    expect(parseDmOtherUserId('dm:alice:alice', 'alice')).toBeNull();
  });

  it('빈 문자열은 null', () => {
    expect(parseDmOtherUserId('', 'alice')).toBeNull();
  });
});

describe('isDmParticipant', () => {
  it('채널의 두 토큰 중 하나와 정확히 일치하면 true', () => {
    expect(isDmParticipant('dm:alice:bob', 'alice')).toBe(true);
    expect(isDmParticipant('dm:alice:bob', 'bob')).toBe(true);
  });

  it('포함되지 않으면 false', () => {
    expect(isDmParticipant('dm:alice:bob', 'carol')).toBe(false);
  });

  it('substring false-positive를 막는다 — userId가 다른 ID의 부분 문자열이라도 false', () => {
    // "ali"는 "alice"의 substring이지만 별개의 사용자.
    expect(isDmParticipant('dm:alice:bob', 'ali')).toBe(false);
    expect(isDmParticipant('dm:alice:bob', 'lic')).toBe(false);
  });

  it('"dm:" prefix 없으면 false', () => {
    expect(isDmParticipant('chat:alice:bob', 'alice')).toBe(false);
  });

  it('토큰 수가 3개가 아니면 false', () => {
    expect(isDmParticipant('dm:alice', 'alice')).toBe(false);
    expect(isDmParticipant('dm:alice:bob:carol', 'alice')).toBe(false);
  });
});

describe('computeReactivateIds', () => {
  it('hide 시점 이후 새 메시지가 있는 채널 ID만 반환', () => {
    const hides = [
      { channelId: 'c1', hiddenAt: new Date('2026-05-09T10:00:00Z') },
      { channelId: 'c2', hiddenAt: new Date('2026-05-09T10:00:00Z') },
    ];
    const lastMap = new Map([
      ['c1', new Date('2026-05-09T11:00:00Z')], // 1시간 뒤 새 메시지 → reactivate
      ['c2', new Date('2026-05-09T09:00:00Z')], // 1시간 전 (hide 이전) → 유지
    ]);
    expect(computeReactivateIds(hides, lastMap)).toEqual(['c1']);
  });

  it('마지막 메시지가 없는 채널은 reactivate 안 함', () => {
    const hides = [{ channelId: 'c1', hiddenAt: new Date('2026-05-09T10:00:00Z') }];
    const lastMap = new Map<string, Date | null>([['c1', null]]);
    expect(computeReactivateIds(hides, lastMap)).toEqual([]);
  });

  it('hidden 시점과 정확히 같은 시각의 메시지는 reactivate 안 함 (보수적: strict-after만)', () => {
    const ts = new Date('2026-05-09T10:00:00Z');
    const hides = [{ channelId: 'c1', hiddenAt: ts }];
    const lastMap = new Map([['c1', ts]]);
    expect(computeReactivateIds(hides, lastMap)).toEqual([]);
  });

  it('hides 입력이 비어있으면 빈 배열', () => {
    expect(computeReactivateIds([], new Map())).toEqual([]);
  });

  it('lastMessageMap에 매칭되는 키가 없는 hide는 무시', () => {
    const hides = [{ channelId: 'c1', hiddenAt: new Date('2026-05-09T10:00:00Z') }];
    expect(computeReactivateIds(hides, new Map())).toEqual([]);
  });

  it('순서를 유지하며 여러 채널을 reactivate 가능', () => {
    const t = new Date('2026-05-09T10:00:00Z');
    const t2 = new Date('2026-05-09T11:00:00Z');
    const hides = [
      { channelId: 'c1', hiddenAt: t },
      { channelId: 'c2', hiddenAt: t },
      { channelId: 'c3', hiddenAt: t },
    ];
    const lastMap = new Map([
      ['c1', t2],
      ['c2', t2],
      ['c3', t2],
    ]);
    expect(computeReactivateIds(hides, lastMap)).toEqual(['c1', 'c2', 'c3']);
  });
});

describe('computeRemainingHiddenIds', () => {
  it('reactivate된 채널을 제외한 나머지를 Set으로 반환', () => {
    const hides = [{ channelId: 'c1' }, { channelId: 'c2' }, { channelId: 'c3' }];
    const result = computeRemainingHiddenIds(hides, ['c2']);
    expect([...result].sort()).toEqual(['c1', 'c3']);
  });

  it('전부 reactivate되면 빈 Set', () => {
    const hides = [{ channelId: 'c1' }, { channelId: 'c2' }];
    const result = computeRemainingHiddenIds(hides, ['c1', 'c2']);
    expect(result.size).toBe(0);
  });

  it('reactivate 0개면 모든 hide 그대로 유지', () => {
    const hides = [{ channelId: 'c1' }, { channelId: 'c2' }];
    const result = computeRemainingHiddenIds(hides, []);
    expect([...result].sort()).toEqual(['c1', 'c2']);
  });

  it('hides 자체가 비어있으면 빈 Set', () => {
    expect(computeRemainingHiddenIds([], []).size).toBe(0);
    expect(computeRemainingHiddenIds([], ['c1']).size).toBe(0);
  });

  it('Set은 O(1) has() 가능 (호출 측이 추가 가공 없이 prisma notIn에 사용)', () => {
    const result = computeRemainingHiddenIds([{ channelId: 'c1' }], []);
    expect(result.has('c1')).toBe(true);
    expect(result.has('c2')).toBe(false);
  });
});

describe('buildDmListItem', () => {
  it('lastMessage가 있으면 그 createdAt을 lastMessageAt ISO로', () => {
    const item = buildDmListItem({
      channelId: 'c1',
      otherUser: { id: 'u2', name: 'Bob' },
      lastMessage: { content: 'hi', createdAt: new Date('2026-05-09T12:00:00Z') },
      channelCreatedAt: new Date('2026-05-09T10:00:00Z'),
    });
    expect(item.lastMessageAt).toBe('2026-05-09T12:00:00.000Z');
    expect(item.lastMessage?.content).toBe('hi');
  });

  it('lastMessage가 null이면 channelCreatedAt으로 fallback', () => {
    const item = buildDmListItem({
      channelId: 'c1',
      otherUser: { id: 'u2', name: 'Bob' },
      lastMessage: null,
      channelCreatedAt: new Date('2026-05-09T10:00:00Z'),
    });
    expect(item.lastMessageAt).toBe('2026-05-09T10:00:00.000Z');
    expect(item.lastMessage).toBeNull();
  });

  it('otherUser는 그대로 surface (avatarUrl optional 유지)', () => {
    const item = buildDmListItem({
      channelId: 'c1',
      otherUser: { id: 'u2', name: 'Bob', avatarUrl: 'https://example.com/a.png' },
      lastMessage: null,
      channelCreatedAt: new Date('2026-05-09T10:00:00Z'),
    });
    expect(item.otherUser).toEqual({ id: 'u2', name: 'Bob', avatarUrl: 'https://example.com/a.png' });
  });

  it('avatarUrl이 null로 들어오면 null로 surface', () => {
    const item = buildDmListItem({
      channelId: 'c1',
      otherUser: { id: 'u2', name: 'Bob', avatarUrl: null },
      lastMessage: null,
      channelCreatedAt: new Date('2026-05-09T10:00:00Z'),
    });
    expect(item.otherUser.avatarUrl).toBeNull();
  });
});

describe('unknownUserFallback', () => {
  it('알 수 없는 사용자 → id 보존 + name="Unknown"', () => {
    expect(unknownUserFallback('u-missing')).toEqual({ id: 'u-missing', name: 'Unknown' });
  });

  it('빈 ID라도 fallback shape는 일관됨', () => {
    expect(unknownUserFallback('')).toEqual({ id: '', name: 'Unknown' });
  });
});
