import { describe, expect, it } from 'vitest';
import {
  formatClassesText,
  formatClassesCSV,
  buildUsersQuery,
  buildExportFilename,
  ROLE_TABS,
  getStatusLabel,
  getStatusBadgeClass,
  getRoleLabel,
  getRoleBadgeClass,
  buildBulkImportPayload,
  buildExportRow,
  extractErrorMessage,
  formatCreatedAtKR,
  BULK_IMPORT_DEFAULT_PASSWORD,
  BULK_IMPORT_DEFAULT_ROLE,
  type RoleFilter,
  type UserClassEntry,
  type UserItem,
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
  const base = { roleFilter: 'all' as RoleFilter, classFilter: 'all', keyword: '', page: 1, size: 50 };

  it('기본값(전체·빈검색·page1·size50)은 전부 생략 → 빈 문자열', () => {
    expect(buildUsersQuery(base)).toBe('');
  });

  it('role은 all이 아닐 때만 직렬화', () => {
    expect(buildUsersQuery({ ...base, roleFilter: 'INSTRUCTOR' as RoleFilter })).toBe('role=INSTRUCTOR');
  });

  it('classid는 all이 아닐 때만 직렬화', () => {
    expect(buildUsersQuery({ ...base, classFilter: 'class-abc' })).toBe('classid=class-abc');
  });

  it('keyword는 비어있지 않을 때만 직렬화', () => {
    expect(buildUsersQuery({ ...base, keyword: '재헌' })).toBe('keyword=%EC%9E%AC%ED%97%8C');
    expect(buildUsersQuery(base)).toBe('');
  });

  it('page는 1 초과, size는 기본(50) 아닐 때만 직렬화', () => {
    expect(buildUsersQuery({ ...base, page: 3 })).toBe('page=3');
    expect(buildUsersQuery({ ...base, size: 100 })).toBe('size=100');
    expect(buildUsersQuery({ ...base, page: 1, size: 50 })).toBe('');
  });

  it('모든 파라미터 조합(순서: keyword·classid·role·page·size)', () => {
    const qs = buildUsersQuery({
      roleFilter: 'STUDENT' as RoleFilter,
      classFilter: 'class-1',
      keyword: 'kim',
      page: 2,
      size: 100,
    });
    expect(qs).toBe('keyword=kim&classid=class-1&role=STUDENT&page=2&size=100');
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

describe('getStatusLabel', () => {
  it('returns 활성 for active', () => {
    expect(getStatusLabel(true)).toBe('활성');
  });
  it('returns 비활성 for inactive', () => {
    expect(getStatusLabel(false)).toBe('비활성');
  });
});

describe('getStatusBadgeClass', () => {
  it('uses green palette when active', () => {
    expect(getStatusBadgeClass(true)).toContain('green');
  });
  it('uses neutral zinc palette when inactive', () => {
    expect(getStatusBadgeClass(false)).toContain('zinc');
  });
  it('active and inactive class sets are disjoint (no shared color token)', () => {
    const active = getStatusBadgeClass(true).split(/\s+/);
    const inactive = getStatusBadgeClass(false).split(/\s+/);
    expect(active.some((c) => inactive.includes(c))).toBe(false);
  });
});

describe('getRoleLabel', () => {
  it('translates known global role to Korean label', () => {
    expect(getRoleLabel('ADMIN')).toBe('관리자');
    expect(getRoleLabel('USER')).toBe('일반');
    expect(getRoleLabel('BOT')).toBe('봇');
  });

  it('translates known class role to Korean label', () => {
    expect(getRoleLabel('INSTRUCTOR')).toBe('강사');
    expect(getRoleLabel('STUDENT')).toBe('수강생');
  });

  it('falls back to raw string when role is unknown (방어 — 신규 enum 추가 시 빈 라벨 방지)', () => {
    expect(getRoleLabel('GHOST')).toBe('GHOST');
    expect(getRoleLabel('')).toBe('');
  });
});

describe('getRoleBadgeClass', () => {
  it('returns role-specific palette for known global roles', () => {
    expect(getRoleBadgeClass('ADMIN')).toContain('red');
    expect(getRoleBadgeClass('BOT')).toContain('blue');
  });

  it('returns role-specific palette for known class roles', () => {
    expect(getRoleBadgeClass('INSTRUCTOR')).toContain('yellow');
    expect(getRoleBadgeClass('ASSISTANT')).toContain('cyan');
    expect(getRoleBadgeClass('MANAGER')).toContain('blue');
    expect(getRoleBadgeClass('MENTOR')).toContain('green');
    expect(getRoleBadgeClass('STUDENT')).toContain('zinc');
  });

  it('falls back to USER neutral palette when role is unknown', () => {
    expect(getRoleBadgeClass('GHOST')).toBe(getRoleBadgeClass('USER'));
  });

  it('returns non-empty string for any input (UI never renders bare className)', () => {
    expect(getRoleBadgeClass('').length).toBeGreaterThan(0);
    expect(getRoleBadgeClass('NEW_ROLE_TBD').length).toBeGreaterThan(0);
  });
});

describe('buildBulkImportPayload', () => {
  it('returns empty users array for empty input', () => {
    expect(buildBulkImportPayload([])).toEqual({ users: [] });
  });

  it('fills missing password with default and missing role with USER', () => {
    const payload = buildBulkImportPayload([{ name: '재헌', email: 'a@b.com' }]);
    expect(payload.users[0]).toEqual({
      name: '재헌',
      email: 'a@b.com',
      password: BULK_IMPORT_DEFAULT_PASSWORD,
      globalRole: BULK_IMPORT_DEFAULT_ROLE,
    });
  });

  it('preserves explicit password and role when present', () => {
    const payload = buildBulkImportPayload([
      { name: 'X', email: 'x@y.com', password: 'secret123', role: 'ADMIN' },
    ]);
    expect(payload.users[0]).toEqual({
      name: 'X',
      email: 'x@y.com',
      password: 'secret123',
      globalRole: 'ADMIN',
    });
  });

  it('substitutes empty string for missing name/email (server validates downstream)', () => {
    // 빈 문자열은 서버 측 422를 유발해 운영자가 어떤 row가 부정확한지 알 수 있게 한다.
    const payload = buildBulkImportPayload([{}]);
    expect(payload.users[0]?.name).toBe('');
    expect(payload.users[0]?.email).toBe('');
  });

  it('handles mixed rows independently (one valid, one defaulted)', () => {
    const payload = buildBulkImportPayload([
      { name: 'A', email: 'a@x.com', password: 'p1', role: 'INSTRUCTOR' },
      { name: 'B', email: 'b@x.com' },
    ]);
    expect(payload.users).toHaveLength(2);
    expect(payload.users[0]?.password).toBe('p1');
    expect(payload.users[1]?.password).toBe(BULK_IMPORT_DEFAULT_PASSWORD);
    expect(payload.users[0]?.globalRole).toBe('INSTRUCTOR');
    expect(payload.users[1]?.globalRole).toBe(BULK_IMPORT_DEFAULT_ROLE);
  });

  it('default password constant flags as temporary (운영자가 즉시 reset 권장하는 sentinel)', () => {
    // 강한 비밀번호로 두면 운영자가 잊고 그대로 쓸 수 있음 — 의도적으로 단순.
    expect(BULK_IMPORT_DEFAULT_PASSWORD).toBe('changeme123!');
  });

  it('default role is USER (가장 안전한 권한 — 사후 승격 권장)', () => {
    expect(BULK_IMPORT_DEFAULT_ROLE).toBe('USER');
  });
});

describe('formatCreatedAtKR', () => {
  it('returns ko-KR locale date string containing year/month/day', () => {
    const out = formatCreatedAtKR('2026-05-09T12:34:56Z');
    // ICU formats vary by node version ("2026. 5. 9." or similar) — 핵심은 모든 부분이 포함되는지.
    expect(out).toMatch(/2026/);
    expect(out).toMatch(/5/);
    expect(out).toMatch(/9/);
  });

  it('handles ISO date-only strings (no time component)', () => {
    expect(formatCreatedAtKR('2025-01-15')).toMatch(/2025/);
  });
});

describe('buildExportRow', () => {
  const baseUser: UserItem = {
    id: 'u1',
    name: '홍길동',
    email: 'hong@test.com',
    globalRole: 'USER',
    isActive: true,
    createdAt: '2026-05-09T00:00:00Z',
    enrollmentCount: 2,
    classes: [
      { id: 'c1', name: '백엔드 1기', role: 'STUDENT' },
      { id: 'c2', name: 'React 심화', role: 'INSTRUCTOR' },
    ],
  };

  it('uses Korean column headers (Excel에서 곧바로 읽힘)', () => {
    const row = buildExportRow(baseUser);
    expect(Object.keys(row)).toEqual([
      '이름',
      '이메일',
      '역할',
      '상태',
      '소속 클래스',
      '클래스 수',
      '생성일',
    ]);
  });

  it('translates globalRole via ROLE_LABELS, falls back to raw on miss', () => {
    expect(buildExportRow(baseUser)['역할']).toBe('일반');
    const exotic = { ...baseUser, globalRole: 'GHOST' };
    expect(buildExportRow(exotic)['역할']).toBe('GHOST');
  });

  it("renders 활성 / 비활성 via getStatusLabel single source of truth", () => {
    expect(buildExportRow(baseUser)['상태']).toBe('활성');
    expect(buildExportRow({ ...baseUser, isActive: false })['상태']).toBe('비활성');
  });

  it('joins classes with semicolon (CSV-safe — comma collides with column separator)', () => {
    expect(buildExportRow(baseUser)['소속 클래스']).toBe(
      '백엔드 1기 (수강생); React 심화 (강사)',
    );
  });

  it('coerces enrollmentCount to string (always populated, never empty cell)', () => {
    expect(buildExportRow(baseUser)['클래스 수']).toBe('2');
    expect(buildExportRow({ ...baseUser, enrollmentCount: 0 })['클래스 수']).toBe('0');
  });

  it('handles user with no enrollments (empty class string, count "0")', () => {
    const empty = { ...baseUser, enrollmentCount: 0, classes: [] };
    const row = buildExportRow(empty);
    expect(row['소속 클래스']).toBe('');
    expect(row['클래스 수']).toBe('0');
  });

  it('treats null-ish enrollmentCount as 0 (방어 — API가 missing 필드 보내도 cell이 비지 않음)', () => {
    const odd = { ...baseUser, enrollmentCount: null as unknown as number };
    expect(buildExportRow(odd)['클래스 수']).toBe('0');
  });

  it('preserves email and name verbatim (no trimming/encoding)', () => {
    const padded = { ...baseUser, name: '  홍길동  ', email: 'HONG@TEST.COM' };
    const row = buildExportRow(padded);
    expect(row['이름']).toBe('  홍길동  ');
    expect(row['이메일']).toBe('HONG@TEST.COM');
  });

  it('생성일 column uses formatCreatedAtKR (locale year present)', () => {
    expect(buildExportRow(baseUser)['생성일']).toMatch(/2026/);
  });
});

describe('extractErrorMessage', () => {
  it('returns server error.message when present and non-empty', () => {
    expect(extractErrorMessage({ error: { message: '권한 없음' } }, '실패')).toBe('권한 없음');
  });

  it('falls back when input is null (네트워크 실패 시 res.json().catch(() => null))', () => {
    expect(extractErrorMessage(null, '저장 실패')).toBe('저장 실패');
  });

  it('falls back when input is undefined', () => {
    expect(extractErrorMessage(undefined, '삭제 실패')).toBe('삭제 실패');
  });

  it('falls back when input has no error key (e.g. raw success body)', () => {
    expect(extractErrorMessage({ data: { id: 'x' } }, '처리 실패')).toBe('처리 실패');
  });

  it('falls back when error is not an object (e.g. string)', () => {
    expect(extractErrorMessage({ error: 'oops' }, '실패')).toBe('실패');
  });

  it('falls back when error.message is missing', () => {
    expect(extractErrorMessage({ error: { code: 'X' } }, '실패')).toBe('실패');
  });

  it('falls back when error.message is empty string (toast가 빈 문자열로 뜨지 않게)', () => {
    expect(extractErrorMessage({ error: { message: '' } }, '실패')).toBe('실패');
  });

  it('falls back when error.message is non-string (number, object)', () => {
    expect(extractErrorMessage({ error: { message: 500 } }, '실패')).toBe('실패');
    expect(extractErrorMessage({ error: { message: { nested: 'x' } } }, '실패')).toBe('실패');
  });

  it('falls back when input is a primitive (string, number)', () => {
    expect(extractErrorMessage('crash', '실패')).toBe('실패');
    expect(extractErrorMessage(404, '실패')).toBe('실패');
  });

  it('preserves whitespace-only message (trim 책임은 호출 측이 아닌 서버에 있음)', () => {
    expect(extractErrorMessage({ error: { message: '   ' } }, '실패')).toBe('   ');
  });
});
