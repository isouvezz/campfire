import type { MessageDto } from '@campfire/shared';
import { describe, expect, it } from 'vitest';
import {
  EMOJI_SHORTCODES,
  GROUP_WINDOW_MS,
  ROLE_BADGE_COLORS,
  ROLE_COLORS,
  formatDate,
  formatFileSize,
  formatFullDateTime,
  formatRelativeTime,
  formatTime,
  formatTimeShort,
  getRoleBadgeClass,
  getRoleColorClass,
  isSameGroup,
  needsDateSeparator,
  replaceEmojiShortcodes,
} from './_lib';

function buildMsg(overrides: Partial<MessageDto> = {}): MessageDto {
  return {
    id: 'm1',
    channelId: 'c1',
    userId: 'u1',
    userName: 'Alice',
    content: 'hi',
    createdAt: '2026-05-09T01:00:00.000Z',
    updatedAt: '2026-05-09T01:00:00.000Z',
    ...overrides,
  } as MessageDto;
}

describe('formatTime', () => {
  it('delegates to ko-KR toLocaleTimeString hour/minute 2-digit', () => {
    const iso = '2026-05-09T04:07:00.000Z';
    expect(formatTime(iso)).toBe(
      new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
    );
  });
});

describe('formatFullDateTime', () => {
  it('delegates to ko-KR toLocaleString with full year/month/day + h:m:s', () => {
    const iso = '2026-05-09T04:07:33.000Z';
    expect(formatFullDateTime(iso)).toBe(
      new Date(iso).toLocaleString('ko-KR', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    );
  });
});

describe('formatTimeShort', () => {
  it('zero-pads single-digit hour and minute (24-hour)', () => {
    const noon = new Date(2026, 4, 9, 1, 5, 0);
    expect(formatTimeShort(noon.toISOString())).toBe('01:05');
  });

  it('renders 23:59 without padding artifacts', () => {
    const late = new Date(2026, 4, 9, 23, 59, 0);
    expect(formatTimeShort(late.toISOString())).toBe('23:59');
  });

  it('always uses 24-hour clock (afternoon != AM/PM string)', () => {
    const pm = new Date(2026, 4, 9, 14, 8, 0);
    const out = formatTimeShort(pm.toISOString());
    expect(out).toBe('14:08');
    expect(out).not.toMatch(/오전|오후|AM|PM/i);
  });
});

describe('formatDate', () => {
  it('delegates to ko-KR toLocaleDateString with full year/month/day', () => {
    const iso = '2026-05-09T01:00:00.000Z';
    expect(formatDate(iso)).toBe(
      new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' }),
    );
  });
});

describe('formatRelativeTime', () => {
  const now = new Date('2026-05-09T12:00:00.000Z').getTime();

  it('returns "방금" for < 60 seconds', () => {
    const iso = new Date(now - 30_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('방금');
  });

  it('returns "방금" exactly at 59 seconds (boundary < 60)', () => {
    const iso = new Date(now - 59_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('방금');
  });

  it('switches to "1분 전" exactly at 60 seconds', () => {
    const iso = new Date(now - 60_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('1분 전');
  });

  it('returns "N분 전" for minutes < 60', () => {
    const iso = new Date(now - 7 * 60_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('7분 전');
  });

  it('switches to "1시간 전" exactly at 60 minutes', () => {
    const iso = new Date(now - 60 * 60_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('1시간 전');
  });

  it('returns "N시간 전" up to 23h59m', () => {
    const iso = new Date(now - 23 * 60 * 60_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe('23시간 전');
  });

  it('falls back to absolute formatTime at >= 24 hours', () => {
    const iso = new Date(now - 24 * 60 * 60_000).toISOString();
    expect(formatRelativeTime(iso, now)).toBe(formatTime(iso));
  });

  it('uses Date.now() when no `now` argument supplied', () => {
    // 동일 iso로 호출 직전과 직후 시각 차이는 ms 단위 → 둘 다 "방금"이어야 결정적.
    const iso = new Date().toISOString();
    expect(formatRelativeTime(iso)).toBe('방금');
  });
});

describe('ROLE_COLORS / ROLE_BADGE_COLORS', () => {
  const roles = ['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT'] as const;

  it('defines a color for every ClassRole key', () => {
    for (const role of roles) {
      expect(ROLE_COLORS[role]).toMatch(/^text-/);
    }
  });

  it('defines a badge class for every ClassRole key', () => {
    for (const role of roles) {
      expect(ROLE_BADGE_COLORS[role]).toMatch(/^bg-.* text-/);
    }
  });

  it('STUDENT is the only zinc/neutral text color (others are accent hues)', () => {
    expect(ROLE_COLORS.STUDENT).toMatch(/zinc/);
    for (const role of ['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR'] as const) {
      expect(ROLE_COLORS[role]).not.toMatch(/zinc/);
    }
  });
});

describe('getRoleColorClass', () => {
  it('returns the role-specific class for known roles', () => {
    expect(getRoleColorClass('INSTRUCTOR')).toBe(ROLE_COLORS.INSTRUCTOR);
    expect(getRoleColorClass('STUDENT')).toBe(ROLE_COLORS.STUDENT);
  });

  it('returns text-white for unknown role (mapping miss is visually distinct from STUDENT zinc)', () => {
    expect(getRoleColorClass('GHOST')).toBe('text-white');
  });

  it('returns text-white for nullish/empty role', () => {
    expect(getRoleColorClass(undefined)).toBe('text-white');
    expect(getRoleColorClass(null)).toBe('text-white');
    expect(getRoleColorClass('')).toBe('text-white');
  });
});

describe('getRoleBadgeClass', () => {
  it('returns the role-specific class for known roles', () => {
    expect(getRoleBadgeClass('MANAGER')).toBe(ROLE_BADGE_COLORS.MANAGER);
    expect(getRoleBadgeClass('STUDENT')).toBe(ROLE_BADGE_COLORS.STUDENT);
  });

  it('falls back to STUDENT (neutral zinc) for unknown role', () => {
    expect(getRoleBadgeClass('GHOST')).toBe(ROLE_BADGE_COLORS.STUDENT);
  });

  it('falls back to STUDENT for nullish/empty role', () => {
    expect(getRoleBadgeClass(undefined)).toBe(ROLE_BADGE_COLORS.STUDENT);
    expect(getRoleBadgeClass(null)).toBe(ROLE_BADGE_COLORS.STUDENT);
    expect(getRoleBadgeClass('')).toBe(ROLE_BADGE_COLORS.STUDENT);
  });
});

describe('isSameGroup', () => {
  it('returns false when prev is undefined (first message in list)', () => {
    expect(isSameGroup(undefined, buildMsg())).toBe(false);
  });

  it('returns true for optimistic temp- message with empty userId (race-protection)', () => {
    const prev = buildMsg({ id: 'm1', userId: 'u1' });
    const curr = buildMsg({ id: 'temp-x', userId: '', createdAt: '2026-05-09T01:00:00.500Z' });
    expect(isSameGroup(prev, curr)).toBe(true);
  });

  it('returns false for temp- message with populated userId that mismatches prev', () => {
    const prev = buildMsg({ userId: 'u1' });
    const curr = buildMsg({ id: 'temp-x', userId: 'u2', createdAt: '2026-05-09T01:00:00.500Z' });
    expect(isSameGroup(prev, curr)).toBe(false);
  });

  it('returns false when userId differs even within window', () => {
    const prev = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:00:00.000Z' });
    const curr = buildMsg({ userId: 'u2', createdAt: '2026-05-09T01:01:00.000Z' });
    expect(isSameGroup(prev, curr)).toBe(false);
  });

  it('returns true when same userId and within 5-minute window', () => {
    const prev = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:00:00.000Z' });
    const curr = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:04:59.000Z' });
    expect(isSameGroup(prev, curr)).toBe(true);
  });

  it('returns false when same userId but exactly at the window boundary (5 min — strict <)', () => {
    const prev = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:00:00.000Z' });
    const curr = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:05:00.000Z' });
    expect(isSameGroup(prev, curr)).toBe(false);
  });

  it('returns false when same userId but window exceeded', () => {
    const prev = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:00:00.000Z' });
    const curr = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:10:00.000Z' });
    expect(isSameGroup(prev, curr)).toBe(false);
  });

  it('compares absolute time diff so out-of-order messages still group', () => {
    const prev = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:05:00.000Z' });
    const curr = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:01:00.000Z' });
    expect(isSameGroup(prev, curr)).toBe(true);
  });

  it('respects custom groupWindowMs override', () => {
    const prev = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:00:00.000Z' });
    const curr = buildMsg({ userId: 'u1', createdAt: '2026-05-09T01:00:30.000Z' });
    // 60s window — 30s diff fits.
    expect(isSameGroup(prev, curr, 60_000)).toBe(true);
    // 10s window — 30s diff exceeds.
    expect(isSameGroup(prev, curr, 10_000)).toBe(false);
  });
});

describe('GROUP_WINDOW_MS', () => {
  it('is 5 minutes in ms (race-flicker prevention budget)', () => {
    expect(GROUP_WINDOW_MS).toBe(5 * 60 * 1000);
  });
});

describe('needsDateSeparator', () => {
  it('returns true when prev is undefined (first message in list)', () => {
    expect(needsDateSeparator(undefined, buildMsg())).toBe(true);
  });

  it('returns true when prev and curr fall on different local-locale dates', () => {
    // Local Date 생성으로 호스트 타임존 영향 제거 — KST/UTC/PST 어디서 돌아도 두 날짜가 다르도록.
    const prev = buildMsg({ createdAt: new Date(2026, 4, 8, 12, 0).toISOString() });
    const curr = buildMsg({ createdAt: new Date(2026, 4, 9, 12, 0).toISOString() });
    expect(needsDateSeparator(prev, curr)).toBe(true);
  });

  it('returns false when prev and curr fall on the same local-locale date', () => {
    const prev = buildMsg({ createdAt: new Date(2026, 4, 9, 1, 0).toISOString() });
    const curr = buildMsg({ createdAt: new Date(2026, 4, 9, 23, 30).toISOString() });
    expect(needsDateSeparator(prev, curr)).toBe(false);
  });
});

describe('EMOJI_SHORTCODES', () => {
  it('exposes the well-known thumbsup mapping', () => {
    expect(EMOJI_SHORTCODES[':thumbsup:']).toBe('👍');
  });

  it('uses lowercase :colon-wrapped: keys', () => {
    for (const key of Object.keys(EMOJI_SHORTCODES)) {
      expect(key.startsWith(':')).toBe(true);
      expect(key.endsWith(':')).toBe(true);
      expect(key).toBe(key.toLowerCase());
    }
  });

  it('maps every key to a non-empty string value', () => {
    for (const value of Object.values(EMOJI_SHORTCODES)) {
      expect(typeof value).toBe('string');
      expect(value.length).toBeGreaterThan(0);
    }
  });
});

describe('replaceEmojiShortcodes', () => {
  it('returns empty string for empty input', () => {
    expect(replaceEmojiShortcodes('')).toBe('');
  });

  it('passes through text without any shortcode unchanged', () => {
    expect(replaceEmojiShortcodes('hello world')).toBe('hello world');
  });

  it('replaces a single known shortcode', () => {
    expect(replaceEmojiShortcodes(':thumbsup:')).toBe('👍');
  });

  it('replaces multiple distinct shortcodes within one string', () => {
    expect(replaceEmojiShortcodes(':fire: :rocket:')).toBe('🔥 🚀');
  });

  it('replaces every occurrence of the same shortcode', () => {
    expect(replaceEmojiShortcodes(':heart::heart:')).toBe('❤️❤️');
  });

  it('leaves unknown :word: shortcodes intact (preserves user typos / colon usage)', () => {
    expect(replaceEmojiShortcodes(':notarealemoji:')).toBe(':notarealemoji:');
  });

  it('leaves shortcodes-with-spaces alone (regex requires :word:)', () => {
    expect(replaceEmojiShortcodes(': thumbsup :')).toBe(': thumbsup :');
  });

  it('replaces shortcodes embedded in surrounding text', () => {
    expect(replaceEmojiShortcodes('great work :clap: team')).toBe('great work 👏 team');
  });

  it('handles digit-suffixed keys like :100:', () => {
    expect(replaceEmojiShortcodes('score :100:')).toBe('score 💯');
  });
});

describe('formatFileSize', () => {
  it('renders zero bytes as "0B"', () => {
    expect(formatFileSize(0)).toBe('0B');
  });

  it('renders sub-KiB sizes in raw bytes with no decimal', () => {
    expect(formatFileSize(1)).toBe('1B');
    expect(formatFileSize(512)).toBe('512B');
    expect(formatFileSize(1023)).toBe('1023B');
  });

  it('renders >=1KiB but <1MiB in KB rounded to integer', () => {
    expect(formatFileSize(1024)).toBe('1KB');
    expect(formatFileSize(1024 * 10)).toBe('10KB');
    // 1500 / 1024 = 1.46... → rounded to "1KB"
    expect(formatFileSize(1500)).toBe('1KB');
  });

  it('renders >=1MiB in MB with one decimal place', () => {
    expect(formatFileSize(1024 * 1024)).toBe('1.0MB');
    expect(formatFileSize(2.5 * 1024 * 1024)).toBe('2.5MB');
    expect(formatFileSize(10 * 1024 * 1024)).toBe('10.0MB');
  });

  it('handles boundary at exactly 1024 bytes (lower bound of KB tier)', () => {
    expect(formatFileSize(1023)).toBe('1023B');
    expect(formatFileSize(1024)).toBe('1KB');
  });

  it('handles boundary at exactly 1MiB (lower bound of MB tier)', () => {
    expect(formatFileSize(1024 * 1024 - 1)).toBe('1024KB');
    expect(formatFileSize(1024 * 1024)).toBe('1.0MB');
  });
});
