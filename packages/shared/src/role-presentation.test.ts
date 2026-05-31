import { describe, it, expect } from 'vitest';
import { getAssignableRoles, isCameraNudgeTarget } from './role-presentation';

describe('isCameraNudgeTarget — 카메라 켜주세요 모달은 수강생에게만', () => {
  it('수강생(STUDENT)만 true', () => {
    expect(isCameraNudgeTarget('STUDENT')).toBe(true);
  });
  it('강사·보조강사·매니저·멘토는 false', () => {
    expect(isCameraNudgeTarget('INSTRUCTOR')).toBe(false);
    expect(isCameraNudgeTarget('ASSISTANT')).toBe(false);
    expect(isCameraNudgeTarget('MANAGER')).toBe(false);
    expect(isCameraNudgeTarget('MENTOR')).toBe(false);
  });
  it('역할 미상(undefined/null)은 false(나가지 않음 — 보수적)', () => {
    expect(isCameraNudgeTarget(undefined)).toBe(false);
    expect(isCameraNudgeTarget(null)).toBe(false);
  });
});

describe('getAssignableRoles', () => {
  it('자기 자신은 빈 배열', () => {
    expect(
      getAssignableRoles({ isAdmin: true, actorRole: 'MANAGER', targetRole: 'STUDENT', isSelf: true }),
    ).toEqual([]);
  });

  it('ADMIN은 5역할 전부', () => {
    expect(
      getAssignableRoles({ isAdmin: true, actorRole: null, targetRole: 'STUDENT', isSelf: false }),
    ).toEqual(['INSTRUCTOR', 'ASSISTANT', 'MANAGER', 'MENTOR', 'STUDENT']);
  });

  it('매니저는 비-매니저 대상에게 매니저 제외 4역할', () => {
    expect(
      getAssignableRoles({ isAdmin: false, actorRole: 'MANAGER', targetRole: 'STUDENT', isSelf: false }),
    ).toEqual(['INSTRUCTOR', 'ASSISTANT', 'MENTOR', 'STUDENT']);
  });

  it('매니저는 다른 매니저를 변경 불가(빈 배열)', () => {
    expect(
      getAssignableRoles({ isAdmin: false, actorRole: 'MANAGER', targetRole: 'MANAGER', isSelf: false }),
    ).toEqual([]);
  });

  it('관리역할 아닌 actor는 권한 없음(빈 배열)', () => {
    expect(
      getAssignableRoles({ isAdmin: false, actorRole: 'MENTOR', targetRole: 'STUDENT', isSelf: false }),
    ).toEqual([]);
    expect(
      getAssignableRoles({ isAdmin: false, actorRole: null, targetRole: 'STUDENT', isSelf: false }),
    ).toEqual([]);
    expect(
      getAssignableRoles({ isAdmin: false, actorRole: 'INSTRUCTOR', targetRole: 'STUDENT', isSelf: false }),
    ).toEqual([]);
  });

  it('isSelf가 관리역할 판정보다 먼저 단락된다', () => {
    expect(
      getAssignableRoles({ isAdmin: false, actorRole: 'MANAGER', targetRole: 'STUDENT', isSelf: true }),
    ).toEqual([]);
  });
});
