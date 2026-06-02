import { describe, expect, it } from 'vitest';
import {
  STATUS_TABS,
  CLONE_SUFFIX,
  getClassStatusLabel,
  getClassStatusBadgeClass,
  formatInstructors,
  formatCreatedAtKR,
  filterClasses,
  buildCreateClassBody,
  buildClonePayload,
  buildArchiveTogglePayload,
  type ClassItem,
  type StatusFilter,
} from './_lib';

const baseClass = (overrides: Partial<ClassItem> = {}): ClassItem => ({
  id: 'c1',
  name: '백엔드 1기',
  description: null,
  isArchived: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  memberCount: 0,
  channelCount: 0,
  instructors: [],
  ...overrides,
});

describe('STATUS_TABS', () => {
  it('exposes 3 filter tabs in operator-priority order (all → active → archived)', () => {
    expect(STATUS_TABS.map((t) => t.key)).toEqual(['all', 'active', 'archived']);
  });

  it('uses Korean labels', () => {
    expect(STATUS_TABS.map((t) => t.label)).toEqual(['전체', '활성', '보관됨']);
  });
});

describe('getClassStatusLabel', () => {
  it('returns 활성 when not archived', () => {
    expect(getClassStatusLabel(false)).toBe('활성');
  });

  it('returns 보관됨 when archived', () => {
    expect(getClassStatusLabel(true)).toBe('보관됨');
  });
});

describe('getClassStatusBadgeClass', () => {
  it('uses green palette for active classes (operational emphasis)', () => {
    expect(getClassStatusBadgeClass(false)).toBe('bg-green-500/10 text-green-400');
  });

  it('uses zinc neutral palette for archived classes (visually de-emphasized)', () => {
    expect(getClassStatusBadgeClass(true)).toBe('bg-zinc-700 text-zinc-400');
  });

  it('active and archived badge classes are disjoint (no shared tokens)', () => {
    const active = getClassStatusBadgeClass(false).split(' ');
    const archived = getClassStatusBadgeClass(true).split(' ');
    expect(active.some((cls) => archived.includes(cls))).toBe(false);
  });
});

describe('formatInstructors', () => {
  it('returns dash for empty array', () => {
    expect(formatInstructors([])).toBe('-');
  });

  it('returns dash for null', () => {
    expect(formatInstructors(null)).toBe('-');
  });

  it('returns dash for undefined', () => {
    expect(formatInstructors(undefined)).toBe('-');
  });

  it('joins single instructor without separator artifacts', () => {
    expect(formatInstructors(['김강사'])).toBe('김강사');
  });

  it('joins multiple instructors with comma + space', () => {
    expect(formatInstructors(['김강사', '이멘토', '박튜터'])).toBe('김강사, 이멘토, 박튜터');
  });
});

describe('formatCreatedAtKR', () => {
  it('formats ISO date in ko-KR locale (delegates to toLocaleDateString)', () => {
    const iso = '2026-05-09T10:30:00.000Z';
    expect(formatCreatedAtKR(iso)).toBe(new Date(iso).toLocaleDateString('ko-KR'));
  });

  it('contains the year for non-edge dates (ICU variant tolerant)', () => {
    expect(formatCreatedAtKR('2026-05-09T00:00:00.000Z')).toMatch(/2026/);
  });
});

describe('filterClasses', () => {
  const classes: ClassItem[] = [
    baseClass({ id: 'a', name: '백엔드 1기', isArchived: false }),
    baseClass({ id: 'b', name: 'React 심화', isArchived: false }),
    baseClass({ id: 'c', name: 'Old Class', isArchived: true }),
  ];

  it('returns all when statusFilter=all and search empty', () => {
    expect(filterClasses(classes, { search: '', statusFilter: 'all' })).toHaveLength(3);
  });

  it('filters out archived when statusFilter=active', () => {
    const result = filterClasses(classes, { search: '', statusFilter: 'active' });
    expect(result.map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('keeps only archived when statusFilter=archived', () => {
    const result = filterClasses(classes, { search: '', statusFilter: 'archived' });
    expect(result.map((c) => c.id)).toEqual(['c']);
  });

  it('case-insensitive substring match on name', () => {
    expect(filterClasses(classes, { search: 'react', statusFilter: 'all' })).toHaveLength(1);
    expect(filterClasses(classes, { search: 'REACT', statusFilter: 'all' })).toHaveLength(1);
  });

  it('matches partial Korean substring', () => {
    expect(filterClasses(classes, { search: '백엔드', statusFilter: 'all' })).toHaveLength(1);
  });

  it('combines status + search (intersection)', () => {
    const result = filterClasses(classes, { search: 'old', statusFilter: 'archived' });
    expect(result.map((c) => c.id)).toEqual(['c']);
  });

  it('returns empty when status excludes all matches', () => {
    expect(filterClasses(classes, { search: 'old', statusFilter: 'active' })).toEqual([]);
  });

  it('preserves input order for matches', () => {
    const result = filterClasses(classes, { search: '', statusFilter: 'active' });
    expect(result[0]?.id).toBe('a');
    expect(result[1]?.id).toBe('b');
  });

  it('returns empty array (not the original) — no mutation of input', () => {
    const input = [baseClass({ id: 'x', name: 'X' })];
    const result = filterClasses(input, { search: 'nomatch', statusFilter: 'all' });
    expect(result).toEqual([]);
    expect(input).toHaveLength(1);
  });

  it('exhaustively handles all StatusFilter union values', () => {
    const filters: StatusFilter[] = ['all', 'active', 'archived'];
    for (const f of filters) {
      expect(() => filterClasses(classes, { search: '', statusFilter: f })).not.toThrow();
    }
  });
});

describe('buildCreateClassBody', () => {
  it('trims whitespace from name', () => {
    expect(buildCreateClassBody('  백엔드 1기  ', '')).toEqual({
      name: '백엔드 1기',
      description: null,
    });
  });

  it('normalizes empty description to null (DB nullable intent)', () => {
    expect(buildCreateClassBody('Class', '   ').description).toBeNull();
  });

  it('preserves non-empty trimmed description', () => {
    expect(buildCreateClassBody('Class', '  설명  ').description).toBe('설명');
  });

  it('null returned for whitespace-only description (single source of truth for empty)', () => {
    expect(buildCreateClassBody('A', '').description).toBeNull();
    expect(buildCreateClassBody('A', '\t\n').description).toBeNull();
  });

  it('id 미지정/공백이면 id 키를 포함하지 않음(uuid 자동)', () => {
    expect('id' in buildCreateClassBody('A', '')).toBe(false);
    expect('id' in buildCreateClassBody('A', '', '   ')).toBe(false);
  });

  it('id 지정 시 trim하여 포함', () => {
    expect(buildCreateClassBody('A', '', '  2026-sswu  ')).toEqual({ name: 'A', description: null, id: '2026-sswu' });
  });
});

describe('buildClonePayload', () => {
  it('appends 복사본 suffix to original name', () => {
    expect(buildClonePayload('백엔드 1기')).toEqual({ name: '백엔드 1기 (복사본)' });
  });

  it('handles empty original name (still appends suffix)', () => {
    expect(buildClonePayload('')).toEqual({ name: ' (복사본)' });
  });

  it('CLONE_SUFFIX is the canonical token used in the payload', () => {
    const result = buildClonePayload('X');
    expect(result.name.endsWith(CLONE_SUFFIX)).toBe(true);
  });
});

describe('buildArchiveTogglePayload', () => {
  it('flips false → true (archive an active class)', () => {
    expect(buildArchiveTogglePayload(false)).toEqual({ isArchived: true });
  });

  it('flips true → false (unarchive a stored class)', () => {
    expect(buildArchiveTogglePayload(true)).toEqual({ isArchived: false });
  });
});
