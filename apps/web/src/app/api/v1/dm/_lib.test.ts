import { describe, expect, it } from 'vitest';
import {
  buildChannelUserMap,
  buildDmChannelName,
  buildDmListItem,
  buildHiddenIdsNotInClause,
  buildLastMessageMap,
  computeReactivateIds,
  computeRemainingHiddenIds,
  DM_NAME_PREFIX,
  isDmParticipant,
  parseDmOtherUserId,
  uniqueOtherUserIds,
  unknownUserFallback,
  validateCreateDmInput,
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

describe('validateCreateDmInput', () => {
  it('정상 targetUserId면 ok=true + targetUserId 유지', () => {
    const r = validateCreateDmInput({ targetUserId: 'u2' }, 'u1');
    expect(r).toEqual({ ok: true, targetUserId: 'u2' });
  });

  it('targetUserId 누락 시 VALIDATION_ERROR / 400 / "targetUserId required"', () => {
    expect(validateCreateDmInput({}, 'u1')).toEqual({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'targetUserId required',
      status: 400,
    });
  });

  it('targetUserId가 빈 문자열이어도 누락과 동일하게 처리 (falsy 가드)', () => {
    expect(validateCreateDmInput({ targetUserId: '' }, 'u1')).toEqual({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'targetUserId required',
      status: 400,
    });
  });

  it('targetUserId가 null/undefined도 누락과 동일', () => {
    expect(validateCreateDmInput({ targetUserId: null }, 'u1').ok).toBe(false);
    expect(validateCreateDmInput({ targetUserId: undefined }, 'u1').ok).toBe(false);
  });

  it('targetUserId === currentUserId면 "Cannot DM yourself" + 400', () => {
    expect(validateCreateDmInput({ targetUserId: 'u1' }, 'u1')).toEqual({
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'Cannot DM yourself',
      status: 400,
    });
  });

  it('두 거절 사유 모두 status 400으로 통일 (호출 측 status 분기 불필요)', () => {
    const a = validateCreateDmInput({}, 'u1');
    const b = validateCreateDmInput({ targetUserId: 'u1' }, 'u1');
    if (a.ok || b.ok) throw new Error('expected both reject');
    expect(a.status).toBe(400);
    expect(b.status).toBe(400);
  });
});

describe('buildHiddenIdsNotInClause', () => {
  it('빈 Set이면 spread 시 영향 없는 빈 객체를 반환', () => {
    expect(buildHiddenIdsNotInClause(new Set())).toEqual({});
  });

  it('비어있지 않으면 { id: { notIn: [...] } } 형태', () => {
    const result = buildHiddenIdsNotInClause(new Set(['c1', 'c2']));
    expect(result).toHaveProperty('id');
    expect((result as { id: { notIn: string[] } }).id.notIn.sort()).toEqual(['c1', 'c2']);
  });

  it('단일 요소 Set도 배열로 변환', () => {
    const result = buildHiddenIdsNotInClause(new Set(['only']));
    expect((result as { id: { notIn: string[] } }).id.notIn).toEqual(['only']);
  });

  it('호출 시 새 배열 생성 — 입력 Set 변경 후에도 결과 영향 없음 (방어적)', () => {
    const set = new Set(['c1']);
    const result = buildHiddenIdsNotInClause(set);
    set.add('c2');
    expect((result as { id: { notIn: string[] } }).id.notIn).toEqual(['c1']);
  });
});

describe('buildLastMessageMap', () => {
  it('groupBy 결과를 channelId → _max.createdAt Map으로 변환', () => {
    const date = new Date('2026-05-09T12:00:00Z');
    const groups = [
      { channelId: 'c1', _max: { createdAt: date } },
      { channelId: 'c2', _max: { createdAt: null } },
    ];
    const map = buildLastMessageMap(groups);
    expect(map.get('c1')).toBe(date);
    expect(map.get('c2')).toBeNull();
  });

  it('빈 입력이면 빈 Map', () => {
    expect(buildLastMessageMap([]).size).toBe(0);
  });

  it('Date|null 타입 보존 — _max.createdAt이 null인 채널도 키는 존재해 has() true', () => {
    const map = buildLastMessageMap([{ channelId: 'c1', _max: { createdAt: null } }]);
    expect(map.has('c1')).toBe(true);
    expect(map.get('c1')).toBeNull();
  });

  it('동일 channelId가 두 번 나오면 마지막 값으로 덮어씀 (Map 표준 동작)', () => {
    const t1 = new Date('2026-05-09T10:00:00Z');
    const t2 = new Date('2026-05-09T11:00:00Z');
    const map = buildLastMessageMap([
      { channelId: 'c1', _max: { createdAt: t1 } },
      { channelId: 'c1', _max: { createdAt: t2 } },
    ]);
    expect(map.get('c1')).toBe(t2);
  });
});

describe('buildChannelUserMap', () => {
  it('정상 DM 채널만 channelId → otherUserId Map에 포함', () => {
    const channels = [
      { id: 'ch1', name: 'dm:alice:bob' },
      { id: 'ch2', name: 'dm:alice:carol' },
    ];
    const map = buildChannelUserMap(channels, 'alice');
    expect(map.get('ch1')).toBe('bob');
    expect(map.get('ch2')).toBe('carol');
    expect(map.size).toBe(2);
  });

  it('parseDmOtherUserId가 null을 돌려주는 채널은 결과에서 제외 (형식 오염/권한 없음)', () => {
    const channels = [
      { id: 'ch1', name: 'dm:alice:bob' },
      { id: 'ch2', name: 'invalid-format' }, // prefix 없음
      { id: 'ch3', name: 'dm:carol:dave' }, // currentUser 미참가
      { id: 'ch4', name: 'dm:alice:alice' }, // self DM
    ];
    const map = buildChannelUserMap(channels, 'alice');
    expect([...map.keys()]).toEqual(['ch1']);
    expect(map.get('ch1')).toBe('bob');
  });

  it('빈 채널 목록 → 빈 Map', () => {
    expect(buildChannelUserMap([], 'alice').size).toBe(0);
  });

  it('제네릭 — id+name 외 추가 필드(messages 등)가 있어도 호환', () => {
    const channels = [
      { id: 'ch1', name: 'dm:alice:bob', messages: [{ content: 'hi' }], createdAt: new Date() },
    ];
    const map = buildChannelUserMap(channels, 'alice');
    expect(map.get('ch1')).toBe('bob');
  });

  it('동일 currentUser가 양쪽에 들어간 채널명도 정상 처리', () => {
    const channels = [{ id: 'ch1', name: 'dm:bob:alice' }]; // alice가 두 번째 토큰
    expect(buildChannelUserMap(channels, 'alice').get('ch1')).toBe('bob');
  });
});

describe('uniqueOtherUserIds', () => {
  it('Map values의 distinct 목록을 배열로 반환', () => {
    const map = new Map<string, string>([
      ['ch1', 'u1'],
      ['ch2', 'u2'],
      ['ch3', 'u3'],
    ]);
    expect(uniqueOtherUserIds(map).sort()).toEqual(['u1', 'u2', 'u3']);
  });

  it('동일 사용자가 여러 채널의 상대인 경우 중복 제거', () => {
    const map = new Map<string, string>([
      ['ch1', 'u1'],
      ['ch2', 'u1'], // 같은 사용자
      ['ch3', 'u2'],
    ]);
    expect(uniqueOtherUserIds(map).sort()).toEqual(['u1', 'u2']);
  });

  it('빈 Map → 빈 배열', () => {
    expect(uniqueOtherUserIds(new Map())).toEqual([]);
  });

  it('단일 채널이면 단일 요소 배열', () => {
    const map = new Map<string, string>([['ch1', 'u1']]);
    expect(uniqueOtherUserIds(map)).toEqual(['u1']);
  });
});
