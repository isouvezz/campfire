import { describe, it, expect } from 'vitest';
import {
  ROLE_LABELS,
  ROLE_ORDER,
  MANAGEMENT_ROLES,
  isManagementRole,
  getRoleLabel,
} from '../role-presentation';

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

  it('ROLE_ORDER는 5개 역할 모두 정의', () => {
    expect(Object.keys(ROLE_ORDER).sort()).toEqual([
      'ASSISTANT',
      'INSTRUCTOR',
      'MANAGER',
      'MENTOR',
      'STUDENT',
    ]);
  });

  it('ROLE_ORDER 강사 0 → 수강생 4 순서', () => {
    expect(ROLE_ORDER.INSTRUCTOR).toBe(0);
    expect(ROLE_ORDER.ASSISTANT).toBe(1);
    expect(ROLE_ORDER.MANAGER).toBe(2);
    expect(ROLE_ORDER.MENTOR).toBe(3);
    expect(ROLE_ORDER.STUDENT).toBe(4);
  });

  it('MANAGEMENT_ROLES = INSTRUCTOR/ASSISTANT/MANAGER 3개', () => {
    expect([...MANAGEMENT_ROLES].sort()).toEqual([
      'ASSISTANT',
      'INSTRUCTOR',
      'MANAGER',
    ]);
  });

  it.each([
    ['INSTRUCTOR', true],
    ['ASSISTANT', true],
    ['MANAGER', true],
    ['MENTOR', false],
    ['STUDENT', false],
    ['', false],
    ['UNKNOWN', false],
  ] as const)('isManagementRole(%s) === %s', (role, expected) => {
    expect(isManagementRole(role)).toBe(expected);
  });

  it('isManagementRole 빈/falsy 값 false', () => {
    expect(isManagementRole(undefined)).toBe(false);
    expect(isManagementRole(null)).toBe(false);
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
