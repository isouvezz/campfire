import { describe, it, expect } from 'vitest';
import { sortMembers, formatDuration, formatRelativeTime, formatKstHmm } from './_lib';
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
