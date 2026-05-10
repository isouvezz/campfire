import { describe, expect, it } from 'vitest';
import {
  ROLE_GROUP_ORDER,
  BULK_MEMBER_DEFAULT_ROLE,
  getMemberAvatarBadgeClass,
  getNameInitial,
  formatAttendanceTime,
  formatAttendanceLeftTime,
  formatAttendanceDurationMinutes,
  extractClassErrorMessage,
  buildPatchInfoBody,
  buildAddMemberBody,
  buildBulkMembersPayload,
  buildCreateChannelBody,
  buildRoleChangeBody,
  filterEnrollmentsByRole,
  getInstructors,
} from './_lib';

describe('ROLE_GROUP_ORDER', () => {
  it('lists exactly the 5 class roles', () => {
    expect([...ROLE_GROUP_ORDER].sort()).toEqual(
      ['ASSISTANT', 'INSTRUCTOR', 'MANAGER', 'MENTOR', 'STUDENT'].sort(),
    );
  });

  it('places INSTRUCTOR first (operational priority — strongest authority displayed first)', () => {
    expect(ROLE_GROUP_ORDER[0]).toBe('INSTRUCTOR');
  });

  it('places STUDENT last (largest cohort, lowest priority)', () => {
    expect(ROLE_GROUP_ORDER[ROLE_GROUP_ORDER.length - 1]).toBe('STUDENT');
  });

  it('contains no duplicates', () => {
    expect(new Set(ROLE_GROUP_ORDER).size).toBe(ROLE_GROUP_ORDER.length);
  });
});

describe('getMemberAvatarBadgeClass', () => {
  it('returns the canonical INSTRUCTOR palette (yellow)', () => {
    expect(getMemberAvatarBadgeClass('INSTRUCTOR')).toBe('bg-yellow-500/10 text-yellow-400');
  });

  it('returns the canonical STUDENT palette (zinc)', () => {
    expect(getMemberAvatarBadgeClass('STUDENT')).toBe('bg-zinc-500/10 text-zinc-400');
  });

  it('falls back to STUDENT palette for unknown roles (forward-compatible)', () => {
    expect(getMemberAvatarBadgeClass('UNKNOWN_ROLE')).toBe('bg-zinc-500/10 text-zinc-400');
  });

  it('never returns empty string for known class roles', () => {
    for (const role of ROLE_GROUP_ORDER) {
      expect(getMemberAvatarBadgeClass(role)).not.toBe('');
    }
  });
});

describe('getNameInitial', () => {
  it('returns the first character of the name', () => {
    expect(getNameInitial('김강사')).toBe('김');
  });

  it('trims leading whitespace before taking the initial', () => {
    expect(getNameInitial('  김강사')).toBe('김');
  });

  it('returns empty string for null', () => {
    expect(getNameInitial(null)).toBe('');
  });

  it('returns empty string for undefined', () => {
    expect(getNameInitial(undefined)).toBe('');
  });

  it('returns empty string for empty string', () => {
    expect(getNameInitial('')).toBe('');
  });

  it('returns empty string for whitespace-only', () => {
    expect(getNameInitial('   ')).toBe('');
  });

  it('handles ASCII names', () => {
    expect(getNameInitial('Alice')).toBe('A');
  });
});

describe('formatAttendanceTime', () => {
  it('delegates to Date.toLocaleString ko-KR (matches node ICU output)', () => {
    const iso = '2026-05-09T10:30:00.000Z';
    expect(formatAttendanceTime(iso)).toBe(new Date(iso).toLocaleString('ko-KR'));
  });

  it('contains the year for non-edge dates (ICU variant tolerant)', () => {
    expect(formatAttendanceTime('2026-05-09T00:00:00.000Z')).toMatch(/2026/);
  });
});

describe('formatAttendanceLeftTime', () => {
  it('returns "-" for null (still in session)', () => {
    expect(formatAttendanceLeftTime(null)).toBe('-');
  });

  it('formats valid ISO same as formatAttendanceTime', () => {
    const iso = '2026-05-09T11:00:00.000Z';
    expect(formatAttendanceLeftTime(iso)).toBe(formatAttendanceTime(iso));
  });
});

describe('formatAttendanceDurationMinutes', () => {
  it('returns "-" for null', () => {
    expect(formatAttendanceDurationMinutes(null)).toBe('-');
  });

  it('returns "-" for undefined', () => {
    expect(formatAttendanceDurationMinutes(undefined)).toBe('-');
  });

  it('returns "-" for zero (no attendance accumulated)', () => {
    expect(formatAttendanceDurationMinutes(0)).toBe('-');
  });

  it('returns "-" for negative (defensive — stored data anomaly)', () => {
    expect(formatAttendanceDurationMinutes(-30)).toBe('-');
  });

  it('returns "-" for NaN', () => {
    expect(formatAttendanceDurationMinutes(Number.NaN)).toBe('-');
  });

  it('rounds half-second past 30s up to 1 minute (Math.round)', () => {
    expect(formatAttendanceDurationMinutes(30)).toBe('1');
  });

  it('rounds < 30s down to 0 — not 0 string but still rounded (Math.round semantics)', () => {
    // 29s / 60 = 0.483 → Math.round = 0 → '0' string (not '-' since duration > 0).
    expect(formatAttendanceDurationMinutes(29)).toBe('0');
  });

  it('formats 600s as "10" minutes', () => {
    expect(formatAttendanceDurationMinutes(600)).toBe('10');
  });
});

describe('extractClassErrorMessage', () => {
  it('returns json.error.message when present', () => {
    expect(extractClassErrorMessage({ error: { message: '이미 등록된 멤버입니다' } }, 'fallback'))
      .toBe('이미 등록된 멤버입니다');
  });

  it('returns fallback when json is null', () => {
    expect(extractClassErrorMessage(null, '멤버 추가 실패')).toBe('멤버 추가 실패');
  });

  it('returns fallback when json is not an object', () => {
    expect(extractClassErrorMessage('oops', 'fallback')).toBe('fallback');
  });

  it('returns fallback when error key missing', () => {
    expect(extractClassErrorMessage({}, 'fallback')).toBe('fallback');
  });

  it('returns fallback when error is not an object', () => {
    expect(extractClassErrorMessage({ error: 'string-error' }, 'fallback')).toBe('fallback');
  });

  it('returns fallback when message is empty string', () => {
    expect(extractClassErrorMessage({ error: { message: '' } }, 'fallback')).toBe('fallback');
  });

  it('returns fallback when message is non-string', () => {
    expect(extractClassErrorMessage({ error: { message: 42 } }, 'fallback')).toBe('fallback');
  });
});

describe('buildPatchInfoBody', () => {
  it('trims name', () => {
    expect(buildPatchInfoBody('  백엔드 1기  ', '설명').name).toBe('백엔드 1기');
  });

  it('normalizes empty description to null (DB nullable intent)', () => {
    expect(buildPatchInfoBody('Class', '').description).toBeNull();
  });

  it('normalizes whitespace-only description to null', () => {
    expect(buildPatchInfoBody('Class', '   ').description).toBeNull();
  });

  it('preserves trimmed non-empty description', () => {
    expect(buildPatchInfoBody('Class', '  설명  ').description).toBe('설명');
  });
});

describe('buildAddMemberBody', () => {
  it('trims email', () => {
    expect(buildAddMemberBody('  user@likelion.net  ', 'STUDENT')).toEqual({
      email: 'user@likelion.net',
      role: 'STUDENT',
    });
  });

  it('preserves role exactly (no default substitution at this layer)', () => {
    expect(buildAddMemberBody('a@b.c', 'INSTRUCTOR').role).toBe('INSTRUCTOR');
  });
});

describe('buildBulkMembersPayload', () => {
  it('maps email/role columns from each row', () => {
    expect(buildBulkMembersPayload([
      { email: 'a@b.c', role: 'STUDENT' },
      { email: 'x@y.z', role: 'INSTRUCTOR' },
    ])).toEqual({
      members: [
        { email: 'a@b.c', role: 'STUDENT' },
        { email: 'x@y.z', role: 'INSTRUCTOR' },
      ],
    });
  });

  it('substitutes STUDENT default when role column missing', () => {
    expect(buildBulkMembersPayload([{ email: 'a@b.c' }]).members[0]?.role).toBe('STUDENT');
  });

  it('substitutes empty email when email column missing (server validates)', () => {
    expect(buildBulkMembersPayload([{ role: 'STUDENT' }]).members[0]?.email).toBe('');
  });

  it('returns empty members for empty rows', () => {
    expect(buildBulkMembersPayload([])).toEqual({ members: [] });
  });

  it('BULK_MEMBER_DEFAULT_ROLE is the canonical default sentinel', () => {
    expect(BULK_MEMBER_DEFAULT_ROLE).toBe('STUDENT');
  });

  it('preserves row order', () => {
    const rows = [
      { email: '1@x.y', role: 'STUDENT' },
      { email: '2@x.y', role: 'STUDENT' },
      { email: '3@x.y', role: 'STUDENT' },
    ];
    const out = buildBulkMembersPayload(rows).members;
    expect(out.map((m) => m.email)).toEqual(['1@x.y', '2@x.y', '3@x.y']);
  });
});

describe('buildCreateChannelBody', () => {
  it('trims channel name', () => {
    expect(buildCreateChannelBody('  공지사항  ', 'TEXT')).toEqual({
      name: '공지사항',
      type: 'TEXT',
    });
  });

  it('preserves channel type verbatim', () => {
    expect(buildCreateChannelBody('vc', 'VOICE').type).toBe('VOICE');
    expect(buildCreateChannelBody('a', 'ANNOUNCEMENT').type).toBe('ANNOUNCEMENT');
  });
});

describe('buildRoleChangeBody', () => {
  it('wraps role into a single-field PATCH body', () => {
    expect(buildRoleChangeBody('INSTRUCTOR')).toEqual({ role: 'INSTRUCTOR' });
  });

  it('does not validate role values (delegated to server)', () => {
    expect(buildRoleChangeBody('UNKNOWN')).toEqual({ role: 'UNKNOWN' });
  });
});

describe('filterEnrollmentsByRole', () => {
  const enrollments = [
    { id: '1', role: 'INSTRUCTOR' },
    { id: '2', role: 'STUDENT' },
    { id: '3', role: 'INSTRUCTOR' },
    { id: '4', role: 'STUDENT' },
    { id: '5', role: 'ASSISTANT' },
  ];

  it('returns only enrollments matching the requested role', () => {
    expect(filterEnrollmentsByRole(enrollments, 'INSTRUCTOR').map((e) => e.id)).toEqual(['1', '3']);
  });

  it('returns empty array when no enrollment matches', () => {
    expect(filterEnrollmentsByRole(enrollments, 'MENTOR')).toEqual([]);
  });

  it('returns empty array for empty input', () => {
    expect(filterEnrollmentsByRole([], 'INSTRUCTOR')).toEqual([]);
  });

  it('preserves input order (no sort)', () => {
    const out = filterEnrollmentsByRole(enrollments, 'STUDENT').map((e) => e.id);
    expect(out).toEqual(['2', '4']);
  });

  it('does not mutate the input array', () => {
    const input = [{ role: 'STUDENT' }, { role: 'INSTRUCTOR' }];
    filterEnrollmentsByRole(input, 'STUDENT');
    expect(input).toHaveLength(2);
    expect(input[0]?.role).toBe('STUDENT');
  });

  it('exact-match only — no substring or case-insensitive matching', () => {
    expect(filterEnrollmentsByRole([{ role: 'INSTRUCTOR' }], 'instructor')).toEqual([]);
    expect(filterEnrollmentsByRole([{ role: 'INSTRUCTOR_LEAD' }], 'INSTRUCTOR')).toEqual([]);
  });

  it('preserves the full row shape (generic over T)', () => {
    const rich = [
      { id: 'a', role: 'INSTRUCTOR', user: { name: '김강사' } },
      { id: 'b', role: 'STUDENT', user: { name: '학생1' } },
    ];
    const result = filterEnrollmentsByRole(rich, 'INSTRUCTOR');
    expect(result[0]?.user.name).toBe('김강사');
  });
});

describe('getInstructors', () => {
  it('returns only INSTRUCTOR-role enrollments', () => {
    const enrollments = [
      { id: '1', role: 'INSTRUCTOR' },
      { id: '2', role: 'STUDENT' },
      { id: '3', role: 'INSTRUCTOR' },
    ];
    expect(getInstructors(enrollments).map((e) => e.id)).toEqual(['1', '3']);
  });

  it('returns empty array when no instructors enrolled', () => {
    expect(getInstructors([{ id: '1', role: 'STUDENT' }])).toEqual([]);
  });

  it('returns empty array for empty input', () => {
    expect(getInstructors([])).toEqual([]);
  });

  it('is consistent with filterEnrollmentsByRole(_, "INSTRUCTOR")', () => {
    const enrollments = [
      { id: '1', role: 'INSTRUCTOR' },
      { id: '2', role: 'STUDENT' },
      { id: '3', role: 'INSTRUCTOR' },
      { id: '4', role: 'MENTOR' },
    ];
    expect(getInstructors(enrollments)).toEqual(filterEnrollmentsByRole(enrollments, 'INSTRUCTOR'));
  });
});
