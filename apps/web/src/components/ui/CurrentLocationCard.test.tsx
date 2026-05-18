// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import type { ActivityMemberDto } from '@campfire/shared';
import {
  CurrentLocationCard,
  formatKoreanDuration,
  formatDwellElapsed,
  formatRelativeTimeKr,
} from './CurrentLocationCard';

const FROZEN_NOW = new Date('2026-05-14T05:00:00.000Z');

const baseMember: ActivityMemberDto = {
  userId: 'u1',
  name: '김학생',
  avatarUrl: null,
  role: 'STUDENT',
  status: 'online',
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

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(FROZEN_NOW);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('CurrentLocationCard', () => {
  it('type=CHAT_CHANNEL 라벨 + 체류 시간 표시', () => {
    const member: ActivityMemberDto = {
      ...baseMember,
      derivedStatus: 'ONLINE',
      currentLocation: {
        type: 'CHAT_CHANNEL',
        targetId: 'c1',
        targetLabel: '#일반',
        startedAt: new Date(FROZEN_NOW.getTime() - 45 * 60_000).toISOString(),
      },
    };
    const { getByText } = render(<CurrentLocationCard member={member} />);
    expect(getByText(/#일반/).textContent).toContain('#일반');
    expect(getByText(/45분째/)).toBeTruthy();
  });

  it('type=LOUNGE 라벨 + 체류 시간 (1시간 12분)', () => {
    const member: ActivityMemberDto = {
      ...baseMember,
      derivedStatus: 'ONLINE',
      currentLocation: {
        type: 'LOUNGE',
        targetId: 'lounge1',
        targetLabel: '라운지',
        startedAt: new Date(FROZEN_NOW.getTime() - (60 + 12) * 60_000).toISOString(),
      },
    };
    const { getByText } = render(<CurrentLocationCard member={member} />);
    expect(getByText(/라운지/).textContent).toContain('라운지');
    expect(getByText(/1시간 12분/)).toBeTruthy();
  });

  it('type=DM 받으면 "활동 없음" 표시', () => {
    const member: ActivityMemberDto = {
      ...baseMember,
      derivedStatus: 'ONLINE',
      currentLocation: {
        type: 'DM',
        targetId: 'dm1',
        targetLabel: '@친구',
        startedAt: new Date(FROZEN_NOW.getTime() - 10 * 60_000).toISOString(),
      },
    };
    const { getByText, queryByText } = render(<CurrentLocationCard member={member} />);
    expect(getByText('활동 없음')).toBeTruthy();
    expect(queryByText('@친구')).toBeNull();
  });

  it('currentLocation.type=null → "활동 없음"', () => {
    const { getByText } = render(<CurrentLocationCard member={baseMember} />);
    expect(getByText('활동 없음')).toBeTruthy();
  });

  it('derivedStatus=ONLINE 초록 dot', () => {
    const member: ActivityMemberDto = { ...baseMember, derivedStatus: 'ONLINE' };
    const { getByTestId } = render(<CurrentLocationCard member={member} />);
    const dot = getByTestId('status-dot');
    expect(dot.className).toContain('bg-green-500');
    expect(dot.getAttribute('aria-label')).toBe('온라인');
  });

  it('derivedStatus=OFFLINE 회색 dot', () => {
    const member: ActivityMemberDto = { ...baseMember, derivedStatus: 'OFFLINE' };
    const { getByTestId } = render(<CurrentLocationCard member={member} />);
    const dot = getByTestId('status-dot');
    expect(dot.className).toContain('bg-zinc-500');
    expect(dot.getAttribute('aria-label')).toBe('오프라인');
  });

  it('activeMs 1시간 30분 → "1시간 30분"', () => {
    const member: ActivityMemberDto = {
      ...baseMember,
      activeMs: (60 + 30) * 60_000,
    };
    const { getByText } = render(<CurrentLocationCard member={member} />);
    expect(getByText(/오늘 누적/).textContent).toContain('1시간 30분');
  });

  it('lastActivityAt 30s ago → "방금"', () => {
    const member: ActivityMemberDto = {
      ...baseMember,
      lastActivityAt: new Date(FROZEN_NOW.getTime() - 30_000).toISOString(),
    };
    const { getByText } = render(<CurrentLocationCard member={member} />);
    expect(getByText(/마지막 활동/).textContent).toContain('방금');
  });
});

describe('formatKoreanDuration', () => {
  it('0ms → "0분"', () => {
    expect(formatKoreanDuration(0)).toBe('0분');
  });
  it('59초 → "0분"', () => {
    expect(formatKoreanDuration(59_000)).toBe('0분');
  });
  it('30분 → "30분"', () => {
    expect(formatKoreanDuration(30 * 60_000)).toBe('30분');
  });
  it('1시간 → "1시간"', () => {
    expect(formatKoreanDuration(60 * 60_000)).toBe('1시간');
  });
  it('1시간 30분 → "1시간 30분"', () => {
    expect(formatKoreanDuration((60 + 30) * 60_000)).toBe('1시간 30분');
  });
  it('4시간 12분 → "4시간 12분"', () => {
    expect(formatKoreanDuration((4 * 60 + 12) * 60_000)).toBe('4시간 12분');
  });
});

describe('formatDwellElapsed', () => {
  it('45분 → "45분째"', () => {
    const startedAt = new Date(FROZEN_NOW.getTime() - 45 * 60_000).toISOString();
    expect(formatDwellElapsed(startedAt, FROZEN_NOW)).toBe('45분째');
  });
  it('1시간 12분 → "1시간 12분"', () => {
    const startedAt = new Date(FROZEN_NOW.getTime() - (60 + 12) * 60_000).toISOString();
    expect(formatDwellElapsed(startedAt, FROZEN_NOW)).toBe('1시간 12분');
  });
  it('30초 → "방금"', () => {
    const startedAt = new Date(FROZEN_NOW.getTime() - 30_000).toISOString();
    expect(formatDwellElapsed(startedAt, FROZEN_NOW)).toBe('방금');
  });
});

describe('formatRelativeTimeKr', () => {
  it('30s → "방금"', () => {
    const iso = new Date(FROZEN_NOW.getTime() - 30_000).toISOString();
    expect(formatRelativeTimeKr(iso, FROZEN_NOW)).toBe('방금');
  });
  it('5분 → "5분 전"', () => {
    const iso = new Date(FROZEN_NOW.getTime() - 5 * 60_000).toISOString();
    expect(formatRelativeTimeKr(iso, FROZEN_NOW)).toBe('5분 전');
  });
  it('3시간 → "3시간 전"', () => {
    const iso = new Date(FROZEN_NOW.getTime() - 3 * 60 * 60_000).toISOString();
    expect(formatRelativeTimeKr(iso, FROZEN_NOW)).toBe('3시간 전');
  });
  it('2일 → "2일 전"', () => {
    const iso = new Date(FROZEN_NOW.getTime() - 2 * 24 * 60 * 60_000).toISOString();
    expect(formatRelativeTimeKr(iso, FROZEN_NOW)).toBe('2일 전');
  });
  it('null → "-"', () => {
    expect(formatRelativeTimeKr(null, FROZEN_NOW)).toBe('-');
  });
});
