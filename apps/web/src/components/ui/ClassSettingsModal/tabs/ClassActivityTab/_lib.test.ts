import { describe, it, expect } from 'vitest';
import {
  sortMembers,
  filterMembersByName,
  summarizeStatuses,
  formatDuration,
  formatRelativeTime,
  formatKstHmm,
  formatKoreanDuration,
  formatDwellElapsed,
  formatRelativeTimeKr,
} from './_lib';
import type { ActivityMemberDto } from '@campfire/shared';

const baseMember: Omit<ActivityMemberDto, 'name' | 'status'> = {
  userId: 'u',
  avatarUrl: null,
  role: 'STUDENT',
  statusMessage: null,
  statusEmoji: null,
  firstEnteredAt: null,
  activeMs: 0,
  lastActivityAt: null,
  derivedStatus: 'OFFLINE',
  currentLocation: {
    type: null,
    targetId: null,
    targetLabel: null,
    startedAt: null,
  },
};

describe('sortMembers', () => {
  it('정렬: idle > online > dnd > offline', () => {
    const members: ActivityMemberDto[] = [
      { ...baseMember, userId: 'a', name: '가', status: 'offline' },
      { ...baseMember, userId: 'b', name: '나', status: 'idle' },
      { ...baseMember, userId: 'c', name: '다', status: 'online' },
      { ...baseMember, userId: 'd', name: '라', status: 'dnd' },
    ];
    const sorted = sortMembers(members);
    expect(sorted.map((m) => m.status)).toEqual(['idle', 'online', 'dnd', 'offline']);
  });

  it('같은 status 내 name 가나다순', () => {
    const members: ActivityMemberDto[] = [
      { ...baseMember, userId: 'a', name: '나', status: 'online' },
      { ...baseMember, userId: 'b', name: '가', status: 'online' },
      { ...baseMember, userId: 'c', name: '다', status: 'online' },
    ];
    const sorted = sortMembers(members);
    expect(sorted.map((m) => m.name)).toEqual(['가', '나', '다']);
  });

  it('key=activeMs, dir=desc → 누적 많은 순', () => {
    const members: ActivityMemberDto[] = [
      { ...baseMember, userId: 'a', name: '가', status: 'online', activeMs: 1000 },
      { ...baseMember, userId: 'b', name: '나', status: 'offline', activeMs: 5000 },
      { ...baseMember, userId: 'c', name: '다', status: 'idle', activeMs: 3000 },
    ];
    const sorted = sortMembers(members, 'activeMs', 'desc');
    expect(sorted.map((m) => m.activeMs)).toEqual([5000, 3000, 1000]);
  });

  it('key=name, dir=desc → 역가나다순', () => {
    const members: ActivityMemberDto[] = [
      { ...baseMember, userId: 'a', name: '가', status: 'online' },
      { ...baseMember, userId: 'b', name: '다', status: 'online' },
      { ...baseMember, userId: 'c', name: '나', status: 'online' },
    ];
    const sorted = sortMembers(members, 'name', 'desc');
    expect(sorted.map((m) => m.name)).toEqual(['다', '나', '가']);
  });

  it('key=lastActivityAt, dir=desc → 최근 활동 순, null은 뒤로', () => {
    const members: ActivityMemberDto[] = [
      { ...baseMember, userId: 'a', name: '가', status: 'online', lastActivityAt: '2026-05-12T10:00:00Z' },
      { ...baseMember, userId: 'b', name: '나', status: 'online', lastActivityAt: null },
      { ...baseMember, userId: 'c', name: '다', status: 'online', lastActivityAt: '2026-05-12T12:00:00Z' },
    ];
    const sorted = sortMembers(members, 'lastActivityAt', 'desc');
    expect(sorted.map((m) => m.userId)).toEqual(['c', 'a', 'b']);
  });
});

describe('filterMembersByName', () => {
  const members: ActivityMemberDto[] = [
    { ...baseMember, userId: 'a', name: '김민수', status: 'online' },
    { ...baseMember, userId: 'b', name: '이서연', status: 'online' },
    { ...baseMember, userId: 'c', name: 'Alex Kim', status: 'online' },
  ];

  it('빈/공백 query → 전체', () => {
    expect(filterMembersByName(members, '')).toHaveLength(3);
    expect(filterMembersByName(members, '   ')).toHaveLength(3);
  });

  it('한글 부분일치', () => {
    expect(filterMembersByName(members, '서연').map((m) => m.userId)).toEqual(['b']);
  });

  it('영문 대소문자 무시', () => {
    expect(filterMembersByName(members, 'alex').map((m) => m.userId)).toEqual(['c']);
  });

  it('매칭 없음 → 빈 배열', () => {
    expect(filterMembersByName(members, 'zzz')).toEqual([]);
  });
});

describe('summarizeStatuses', () => {
  it('derivedStatus 기준 online/idle/offline 집계', () => {
    const members: ActivityMemberDto[] = [
      { ...baseMember, userId: 'a', name: '가', status: 'online', derivedStatus: 'ONLINE' },
      { ...baseMember, userId: 'b', name: '나', status: 'dnd', derivedStatus: 'DND' },
      { ...baseMember, userId: 'c', name: '다', status: 'idle', derivedStatus: 'IDLE' },
      { ...baseMember, userId: 'd', name: '라', status: 'offline', derivedStatus: 'OFFLINE' },
      { ...baseMember, userId: 'e', name: '마', status: 'offline', derivedStatus: 'INVISIBLE' },
    ];
    expect(summarizeStatuses(members)).toEqual({ online: 2, idle: 1, offline: 2 });
  });
});

describe('formatKoreanDuration', () => {
  it('1분 미만 → "0분"', () => {
    expect(formatKoreanDuration(0)).toBe('0분');
  });
  it('45분 → "45분"', () => {
    expect(formatKoreanDuration(45 * 60_000)).toBe('45분');
  });
  it('정시 → "2시간"', () => {
    expect(formatKoreanDuration(2 * 60 * 60_000)).toBe('2시간');
  });
  it('2시간 5분 → "2시간 5분"', () => {
    expect(formatKoreanDuration((2 * 60 + 5) * 60_000)).toBe('2시간 5분');
  });
});

describe('formatDwellElapsed', () => {
  const now = new Date('2026-05-12T12:00:00Z');
  it('1분 미만 → "방금"', () => {
    expect(formatDwellElapsed(new Date(now.getTime() - 30_000).toISOString(), now)).toBe('방금');
  });
  it('12분 → "12분째"', () => {
    expect(formatDwellElapsed(new Date(now.getTime() - 12 * 60_000).toISOString(), now)).toBe('12분째');
  });
  it('1시간 10분 → "1시간 10분"', () => {
    expect(formatDwellElapsed(new Date(now.getTime() - 70 * 60_000).toISOString(), now)).toBe('1시간 10분');
  });
});

describe('formatRelativeTimeKr', () => {
  const now = new Date('2026-05-12T12:00:00Z');
  it('null → "-"', () => {
    expect(formatRelativeTimeKr(null, now)).toBe('-');
  });
  it('2일 전 → "2일 전"', () => {
    expect(formatRelativeTimeKr(new Date(now.getTime() - 2 * 24 * 60 * 60_000).toISOString(), now)).toBe('2일 전');
  });
});

describe('formatDuration', () => {
  it('0ms → "0m"', () => {
    expect(formatDuration(0)).toBe('0m');
  });
  it('59초 → "0m"', () => {
    expect(formatDuration(59_000)).toBe('0m');
  });
  it('1분 → "1m"', () => {
    expect(formatDuration(60_000)).toBe('1m');
  });
  it('1시간 → "1h 0m"', () => {
    expect(formatDuration(60 * 60_000)).toBe('1h 0m');
  });
  it('2시간 34분 → "2h 34m"', () => {
    expect(formatDuration((2 * 60 + 34) * 60_000)).toBe('2h 34m');
  });
});

describe('formatRelativeTime', () => {
  it('1초 미만 → "방금"', () => {
    const now = new Date('2026-05-12T12:00:00Z');
    expect(formatRelativeTime(now.toISOString(), now)).toBe('방금');
  });
  it('59초 전 → "방금"', () => {
    const now = new Date('2026-05-12T12:00:00Z');
    const ago = new Date(now.getTime() - 59_000).toISOString();
    expect(formatRelativeTime(ago, now)).toBe('방금');
  });
  it('5분 전 → "5분 전"', () => {
    const now = new Date('2026-05-12T12:00:00Z');
    const ago = new Date(now.getTime() - 5 * 60_000).toISOString();
    expect(formatRelativeTime(ago, now)).toBe('5분 전');
  });
  it('3시간 전 → "3시간 전"', () => {
    const now = new Date('2026-05-12T12:00:00Z');
    const ago = new Date(now.getTime() - 3 * 60 * 60_000).toISOString();
    expect(formatRelativeTime(ago, now)).toBe('3시간 전');
  });
  it('null 입력 → "-"', () => {
    const now = new Date();
    expect(formatRelativeTime(null, now)).toBe('-');
  });
});

describe('formatKstHmm', () => {
  it('UTC 02:42 → KST 11:42', () => {
    expect(formatKstHmm('2026-05-12T02:42:00Z')).toBe('11:42');
  });
  it('null → "-"', () => {
    expect(formatKstHmm(null)).toBe('-');
  });
});
