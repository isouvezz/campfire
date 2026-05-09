import { describe, expect, it } from 'vitest';
import {
  GLOBAL_ROLE_OPTIONS,
  buildAddEnrollmentBody,
  filterAvailableClasses,
  formatMessageCount,
  formatTotalMinutes,
  getEnrollmentRoleBadgeClass,
  type ClassOption,
  type EnrollmentEntry,
} from './_lib';
import { ROLE_BADGE } from '@/lib/constants';

describe('GLOBAL_ROLE_OPTIONS', () => {
  it('lists exactly the three admin globalRole values', () => {
    expect(GLOBAL_ROLE_OPTIONS.map((o) => o.value)).toEqual(['USER', 'ADMIN', 'BOT']);
  });

  it('places 일반 first as the default-friendly choice', () => {
    expect(GLOBAL_ROLE_OPTIONS[0]).toEqual({ value: 'USER', label: '일반' });
  });

  it('uses Korean labels for every option', () => {
    for (const opt of GLOBAL_ROLE_OPTIONS) {
      expect(opt.label.length).toBeGreaterThan(0);
      // Korean code-points only — guards against accidental fallthrough to raw enum values.
      expect(opt.label).toMatch(/^[가-힣]+$/);
    }
  });
});

describe('filterAvailableClasses', () => {
  const allClasses: ClassOption[] = [
    { id: 'c1', name: '백엔드 1기' },
    { id: 'c2', name: 'React 심화' },
    { id: 'c3', name: 'Algo' },
  ];

  it('returns every class when there are no enrollments', () => {
    expect(filterAvailableClasses(allClasses, [])).toEqual(allClasses);
  });

  it('excludes classes the user is already enrolled in', () => {
    const enrollments: EnrollmentEntry[] = [
      { id: 'e1', role: 'STUDENT', class: { id: 'c2', name: 'React 심화' } },
    ];
    expect(filterAvailableClasses(allClasses, enrollments).map((c) => c.id)).toEqual(['c1', 'c3']);
  });

  it('returns an empty list when every class is already enrolled', () => {
    const enrollments: EnrollmentEntry[] = allClasses.map((c, i) => ({
      id: `e${i}`,
      role: 'STUDENT',
      class: { id: c.id, name: c.name },
    }));
    expect(filterAvailableClasses(allClasses, enrollments)).toEqual([]);
  });

  it('preserves the original order of allClasses (used to render select options stably)', () => {
    const enrollments: EnrollmentEntry[] = [
      { id: 'e1', role: 'INSTRUCTOR', class: { id: 'c1', name: '백엔드 1기' } },
    ];
    const filtered = filterAvailableClasses(allClasses, enrollments);
    expect(filtered.map((c) => c.id)).toEqual(['c2', 'c3']);
  });
});

describe('formatTotalMinutes', () => {
  it('rounds seconds to nearest minute', () => {
    expect(formatTotalMinutes(120)).toBe(2);
    expect(formatTotalMinutes(150)).toBe(3); // 2.5 → 3
    expect(formatTotalMinutes(149)).toBe(2); // 2.48 → 2
  });

  it('returns 0 for null/undefined/NaN/negative values (defensive UI default)', () => {
    expect(formatTotalMinutes(null)).toBe(0);
    expect(formatTotalMinutes(undefined)).toBe(0);
    expect(formatTotalMinutes(Number.NaN)).toBe(0);
    expect(formatTotalMinutes(-300)).toBe(0);
  });

  it('returns 0 for sub-30-second sessions (rounding bucket)', () => {
    expect(formatTotalMinutes(29)).toBe(0);
    expect(formatTotalMinutes(0)).toBe(0);
  });
});

describe('formatMessageCount', () => {
  it('formats with Korean locale thousands separator', () => {
    expect(formatMessageCount(1234)).toBe('1,234');
    expect(formatMessageCount(1234567)).toBe('1,234,567');
  });

  it('returns "0" for null/undefined/NaN/negative', () => {
    expect(formatMessageCount(null)).toBe('0');
    expect(formatMessageCount(undefined)).toBe('0');
    expect(formatMessageCount(Number.NaN)).toBe('0');
    expect(formatMessageCount(-1)).toBe('0');
  });

  it('floors decimals — message counts are integers, not partial', () => {
    expect(formatMessageCount(99.9)).toBe('99');
  });

  it('returns "0" for the literal zero (no missing-value coercion confusion)', () => {
    expect(formatMessageCount(0)).toBe('0');
  });
});

describe('buildAddEnrollmentBody', () => {
  it('returns null when classId is empty (skips the request entirely)', () => {
    expect(buildAddEnrollmentBody({ classId: '', role: 'STUDENT' })).toBeNull();
    expect(buildAddEnrollmentBody({ classId: '   ', role: 'STUDENT' })).toBeNull();
  });

  it('trims whitespace from classId', () => {
    expect(buildAddEnrollmentBody({ classId: '  c-42  ', role: 'INSTRUCTOR' })).toEqual({
      classId: 'c-42',
      role: 'INSTRUCTOR',
    });
  });

  it('falls back to STUDENT when role is empty', () => {
    expect(buildAddEnrollmentBody({ classId: 'c1', role: '' })).toEqual({
      classId: 'c1',
      role: 'STUDENT',
    });
  });

  it('passes through a non-empty role unchanged', () => {
    expect(buildAddEnrollmentBody({ classId: 'c1', role: 'MENTOR' })).toEqual({
      classId: 'c1',
      role: 'MENTOR',
    });
  });
});

describe('getEnrollmentRoleBadgeClass', () => {
  it('returns the palette for known class roles', () => {
    expect(getEnrollmentRoleBadgeClass('INSTRUCTOR')).toBe(ROLE_BADGE['INSTRUCTOR']);
    expect(getEnrollmentRoleBadgeClass('ASSISTANT')).toBe(ROLE_BADGE['ASSISTANT']);
    expect(getEnrollmentRoleBadgeClass('MANAGER')).toBe(ROLE_BADGE['MANAGER']);
    expect(getEnrollmentRoleBadgeClass('MENTOR')).toBe(ROLE_BADGE['MENTOR']);
    expect(getEnrollmentRoleBadgeClass('STUDENT')).toBe(ROLE_BADGE['STUDENT']);
  });

  it('falls back to the STUDENT palette for unknown roles (enrollment cannot be USER)', () => {
    expect(getEnrollmentRoleBadgeClass('SOMETHING_NEW')).toBe(ROLE_BADGE['STUDENT']);
    expect(getEnrollmentRoleBadgeClass('')).toBe(ROLE_BADGE['STUDENT']);
  });

  it('STUDENT fallback is zinc-neutral, not red/yellow (avoids alarming color on legacy data)', () => {
    const fallback = getEnrollmentRoleBadgeClass('UNKNOWN_ROLE');
    expect(fallback).toContain('zinc');
    expect(fallback).not.toContain('red');
    expect(fallback).not.toContain('yellow');
  });
});
