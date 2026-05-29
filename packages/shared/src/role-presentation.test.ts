import { describe, it, expect } from 'vitest';
import { getAssignableRoles } from './role-presentation';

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
