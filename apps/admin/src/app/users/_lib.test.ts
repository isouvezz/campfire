import { describe, expect, it } from 'vitest';
import {
  formatClassesText,
  formatClassesCSV,
  buildUsersQuery,
  buildExportFilename,
  ROLE_TABS,
  type RoleFilter,
  type UserClassEntry,
} from './_lib';

const sampleClasses: UserClassEntry[] = [
  { id: 'c1', name: '백엔드 1기', role: 'STUDENT' },
  { id: 'c2', name: 'React 심화', role: 'INSTRUCTOR' },
];

describe('formatClassesText', () => {
  it('returns empty string when no classes', () => {
    expect(formatClassesText([])).toBe('');
  });

  it('joins with comma + space for inline display', () => {
    expect(formatClassesText(sampleClasses)).toBe('백엔드 1기 (수강생), React 심화 (강사)');
  });

  it('falls back to raw role string when ROLE_LABELS lookup misses', () => {
    const odd = [{ id: 'c3', name: 'Edge', role: 'GHOST' as unknown as UserClassEntry['role'] }];
    expect(formatClassesText(odd)).toBe('Edge (GHOST)');
  });
});

describe('formatClassesCSV', () => {
  it('returns empty string when no classes', () => {
    expect(formatClassesCSV([])).toBe('');
  });

  it('joins with semicolon (CSV-safe — comma collides with column separator)', () => {
    expect(formatClassesCSV(sampleClasses)).toBe('백엔드 1기 (수강생); React 심화 (강사)');
  });
});

describe('buildUsersQuery', () => {
  it("omits role param when filter is 'all'", () => {
    expect(buildUsersQuery({ roleFilter: 'all', classFilter: 'all', search: '' })).toBe('');
  });

  it('serializes role when not all', () => {
    expect(
      buildUsersQuery({ roleFilter: 'INSTRUCTOR' as RoleFilter, classFilter: 'all', search: '' }),
    ).toBe('role=INSTRUCTOR');
  });

  it('serializes classId only when not all', () => {
    expect(
      buildUsersQuery({ roleFilter: 'all', classFilter: 'class-abc', search: '' }),
    ).toBe('classId=class-abc');
  });

  it('serializes q only when search is non-empty', () => {
    expect(buildUsersQuery({ roleFilter: 'all', classFilter: 'all', search: '재헌' })).toBe(
      'q=%EC%9E%AC%ED%97%8C',
    );
    expect(buildUsersQuery({ roleFilter: 'all', classFilter: 'all', search: '' })).toBe('');
  });

  it('combines all three params', () => {
    const qs = buildUsersQuery({
      roleFilter: 'STUDENT' as RoleFilter,
      classFilter: 'class-1',
      search: 'kim',
    });
    expect(qs).toBe('role=STUDENT&classId=class-1&q=kim');
  });
});

describe('buildExportFilename', () => {
  const fixedDate = new Date('2026-05-09T03:00:00Z');

  it('omits class slug when filter is all', () => {
    expect(buildExportFilename('all', fixedDate)).toBe('users_2026-05-09');
  });

  it('appends 8-char class slug when filter is a specific id', () => {
    expect(buildExportFilename('class-abc-12345-xyz', fixedDate)).toBe(
      'users_class-ab_2026-05-09',
    );
  });

  it('uses 부분 슬러그 (앞 8자) so very long ids do not blow up the filename', () => {
    const id = 'a'.repeat(40);
    expect(buildExportFilename(id, fixedDate)).toBe(`users_${'a'.repeat(8)}_2026-05-09`);
  });
});

describe('ROLE_TABS', () => {
  it("starts with the '전체' tab", () => {
    expect(ROLE_TABS[0]).toEqual({ key: 'all', label: '전체' });
  });

  it('covers every distinct RoleFilter value exactly once', () => {
    const keys = ROLE_TABS.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    // USER 일반 사용자는 운영 관리 화면에서 별도 탭으로 노출하지 않음 (기본값일 뿐) — 의도적 누락.
    expect(keys).toEqual(['all', 'INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT', 'ADMIN', 'BOT']);
  });

  it('maps every label to a non-empty Korean string', () => {
    for (const tab of ROLE_TABS) {
      expect(tab.label.length).toBeGreaterThan(0);
    }
  });
});
