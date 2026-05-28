import { describe, expect, it } from 'vitest';
import {
  LEVELS,
  SOURCES,
  LEVEL_BADGE,
  getLevelBadge,
  buildClientLogQueryString,
  stringifyContextValue,
  buildContextPreview,
  isContextEmpty,
  levelOptionLabel,
  sourceOptionLabel,
} from './_lib';

describe('LEVELS / SOURCES tuples', () => {
  it("LEVELS first item is the 'all' sentinel followed by ClientLogLevel values", () => {
    expect(LEVELS[0]).toBe('all');
    expect(LEVELS).toContain('error');
    expect(LEVELS).toContain('warn');
    expect(LEVELS).toContain('info');
  });

  it("SOURCES first item is the 'all' sentinel followed by ClientLogSource values", () => {
    expect(SOURCES[0]).toBe('all');
    expect(SOURCES).toContain('video');
    expect(SOURCES).toContain('voice');
    expect(SOURCES).toContain('socket');
    expect(SOURCES).toContain('media');
  });

  it('LEVEL_BADGE covers every concrete level (error/warn/info)', () => {
    for (const lvl of ['error', 'warn', 'info'] as const) {
      expect(LEVEL_BADGE[lvl].bg).toBeTruthy();
      expect(LEVEL_BADGE[lvl].text).toBeTruthy();
    }
  });
});

describe('getLevelBadge', () => {
  it('returns red palette for error', () => {
    expect(getLevelBadge('error').bg).toContain('red');
    expect(getLevelBadge('error').text).toContain('red');
  });

  it('returns amber palette for warn', () => {
    expect(getLevelBadge('warn').bg).toContain('amber');
    expect(getLevelBadge('warn').text).toContain('amber');
  });

  it('returns blue palette for info', () => {
    expect(getLevelBadge('info').bg).toContain('blue');
    expect(getLevelBadge('info').text).toContain('blue');
  });

  it('falls back to zinc for unknown levels (no crash on legacy data)', () => {
    expect(getLevelBadge('debug').bg).toContain('zinc');
    expect(getLevelBadge('').text).toContain('zinc');
  });
});

describe('buildClientLogQueryString', () => {
  const empty = { level: 'all', source: 'all', userSearch: '', dateFrom: '', dateTo: '', pathname: '', browser: '', appVersion: '' };

  it('omits every filter when all are at no-filter values', () => {
    expect(buildClientLogQueryString(empty)).toBe('');
  });

  it('omits level/source when set to "all"', () => {
    expect(buildClientLogQueryString({ ...empty, userSearch: 'jane' })).toBe('user=jane');
  });

  it('includes only non-default filters', () => {
    expect(
      buildClientLogQueryString({
        level: 'error',
        source: 'video',
        userSearch: '',
        dateFrom: '',
        dateTo: '',
        pathname: '',
        browser: '',
        appVersion: '',
      }),
    ).toBe('level=error&source=video');
  });

  it('encodes special characters in user search (URLSearchParams default)', () => {
    const qs = buildClientLogQueryString({ ...empty, userSearch: 'a&b c' });
    expect(qs).toContain('user=a%26b+c');
  });

  it('passes date strings through verbatim (already YYYY-MM-DD from <input type=date>)', () => {
    const qs = buildClientLogQueryString({
      ...empty,
      dateFrom: '2026-05-01',
      dateTo: '2026-05-09',
    });
    expect(qs).toBe('from=2026-05-01&to=2026-05-09');
  });

  it('treats empty-string level/source as falsy (defensive — no "level=" emitted)', () => {
    expect(buildClientLogQueryString({ ...empty, level: '', source: '' })).toBe('');
  });
});

describe('stringifyContextValue', () => {
  it('returns "-" for null/undefined (avoids literal "null" in UI)', () => {
    expect(stringifyContextValue(null)).toBe('-');
    expect(stringifyContextValue(undefined)).toBe('-');
  });

  it('JSON-stringifies plain objects', () => {
    expect(stringifyContextValue({ a: 1 })).toBe('{"a":1}');
  });

  it('JSON-stringifies arrays', () => {
    expect(stringifyContextValue([1, 2])).toBe('[1,2]');
  });

  it('coerces primitives via String()', () => {
    expect(stringifyContextValue(42)).toBe('42');
    expect(stringifyContextValue(true)).toBe('true');
    expect(stringifyContextValue('hi')).toBe('hi');
  });
});

describe('buildContextPreview', () => {
  it('returns "" for null context', () => {
    expect(buildContextPreview(null)).toBe('');
  });

  it('returns "" for empty object', () => {
    expect(buildContextPreview({})).toBe('');
  });

  it('shows at most the first 2 entries by default', () => {
    expect(buildContextPreview({ a: 1, b: 2, c: 3 })).toBe('a: 1, b: 2');
  });

  it('respects custom limit', () => {
    expect(buildContextPreview({ a: 1, b: 2, c: 3 }, 1)).toBe('a: 1');
    expect(buildContextPreview({ a: 1, b: 2, c: 3 }, 5)).toBe('a: 1, b: 2, c: 3');
  });

  it('JSON-stringifies object/array values inline', () => {
    expect(buildContextPreview({ payload: { x: 1 } })).toBe('payload: {"x":1}');
  });

  it('coerces primitives without JSON.stringify (no surrounding quotes for strings)', () => {
    expect(buildContextPreview({ name: 'jane' })).toBe('name: jane');
  });
});

describe('isContextEmpty', () => {
  it('true for null', () => {
    expect(isContextEmpty(null)).toBe(true);
  });

  it('true for empty object', () => {
    expect(isContextEmpty({})).toBe(true);
  });

  it('false for object with at least one key (even falsy value)', () => {
    expect(isContextEmpty({ a: 0 })).toBe(false);
    expect(isContextEmpty({ a: null })).toBe(false);
  });
});

describe('levelOptionLabel / sourceOptionLabel', () => {
  it('"all" → Korean blanket label', () => {
    expect(levelOptionLabel('all')).toBe('레벨 전체');
    expect(sourceOptionLabel('all')).toBe('소스 전체');
  });

  it('non-all values pass through verbatim', () => {
    expect(levelOptionLabel('error')).toBe('error');
    expect(sourceOptionLabel('video')).toBe('video');
  });
});

describe('buildClientLogQueryString — 신규 필터', () => {
  it('pathname·browser·appVersion을 쿼리에 포함', () => {
    const qs = buildClientLogQueryString({
      level: 'all', source: 'all', userSearch: '', dateFrom: '', dateTo: '',
      pathname: '/chat', browser: 'Chrome', appVersion: 'v1',
    });
    const p = new URLSearchParams(qs);
    expect(p.get('pathname')).toBe('/chat');
    expect(p.get('browser')).toBe('Chrome');
    expect(p.get('appVersion')).toBe('v1');
  });
  it('빈 신규 필터는 생략', () => {
    const qs = buildClientLogQueryString({
      level: 'all', source: 'all', userSearch: '', dateFrom: '', dateTo: '',
      pathname: '', browser: '', appVersion: '',
    });
    expect(qs).toBe('');
  });
});
