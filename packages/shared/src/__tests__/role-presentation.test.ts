import { describe, it, expect } from 'vitest';
import { isManagementRole, isLectureModerator, ROLE_ORDER, ROLE_LABELS, MANAGEMENT_ROLES, getRoleLabel } from '../role-presentation';

describe('role-presentation — 5종 역할 단일 source', () => {
  it('ROLE_LABELS는 5개 역할 모두 정의', () => {
    expect(Object.keys(ROLE_LABELS).sort()).toEqual([
      'ASSISTANT',
      'INSTRUCTOR',
      'MANAGER',
      'MENTOR',
      'STUDENT',
    ]);
  });

  it('ROLE_LABELS 한국어 매핑', () => {
    expect(ROLE_LABELS.INSTRUCTOR).toBe('강사');
    expect(ROLE_LABELS.ASSISTANT).toBe('보조강사');
    expect(ROLE_LABELS.MANAGER).toBe('매니저');
    expect(ROLE_LABELS.MENTOR).toBe('멘토');
    expect(ROLE_LABELS.STUDENT).toBe('수강생');
  });

  it('MANAGEMENT_ROLES = MANAGER 1개', () => {
    expect([...MANAGEMENT_ROLES]).toEqual(['MANAGER']);
  });

  it('getRoleLabel 5종은 한국어 라벨', () => {
    expect(getRoleLabel('INSTRUCTOR')).toBe('강사');
    expect(getRoleLabel('ASSISTANT')).toBe('보조강사');
    expect(getRoleLabel('MANAGER')).toBe('매니저');
    expect(getRoleLabel('MENTOR')).toBe('멘토');
    expect(getRoleLabel('STUDENT')).toBe('수강생');
  });

  it('getRoleLabel 알 수 없는 값은 입력 그대로', () => {
    expect(getRoleLabel('UNKNOWN')).toBe('UNKNOWN');
  });

  it('getRoleLabel 빈/falsy 값은 빈 문자열', () => {
    expect(getRoleLabel('')).toBe('');
    expect(getRoleLabel(undefined)).toBe('');
    expect(getRoleLabel(null)).toBe('');
  });
});

describe('isManagementRole — MANAGER 단독', () => {
  it.each([
    ['MANAGER', true], ['INSTRUCTOR', false], ['ASSISTANT', false],
    ['MENTOR', false], ['STUDENT', false], [undefined, false],
  ])('%s → %s', (role, expected) => {
    expect(isManagementRole(role as string | undefined)).toBe(expected);
  });
});

describe('isLectureModerator — 강사·보조·매니저', () => {
  it.each([
    ['INSTRUCTOR', true], ['ASSISTANT', true], ['MANAGER', true],
    ['MENTOR', false], ['STUDENT', false], [undefined, false],
  ])('%s → %s', (role, expected) => {
    expect(isLectureModerator(role as string | undefined)).toBe(expected);
  });
});

describe('ROLE_ORDER — 표시 순서 불변', () => {
  it('강사>보조>매니저>멘토>수강생 순', () => {
    expect(ROLE_ORDER).toEqual({ INSTRUCTOR: 0, ASSISTANT: 1, MANAGER: 2, MENTOR: 3, STUDENT: 4 });
  });
});
