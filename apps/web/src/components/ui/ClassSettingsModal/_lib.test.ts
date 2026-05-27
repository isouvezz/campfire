import { describe, it, expect } from 'vitest';
import { canEditClassSettings, canManageMember, TAB_IDS } from './_lib';

describe('TAB_IDS', () => {
  it('TAB_IDS includes auto-messages and matches current tab count', () => {
    expect(TAB_IDS).toContain('auto-messages');
    // lounge 비활성 + 클래스 색상·공지 채널 탭 제거 → 7개 (공지 전환은 채널 설정으로 이전)
    expect(TAB_IDS).not.toContain('lounge');
    expect(TAB_IDS).not.toContain('color');
    expect(TAB_IDS).not.toContain('announcements');
    expect(TAB_IDS).toHaveLength(7);
  });
});

describe('canEditClassSettings', () => {
  it.each([
    ['INSTRUCTOR', false, false],  // 매니저 전용으로 변경
    ['ASSISTANT', false, false],   // 매니저 전용으로 변경
    ['MANAGER', false, true],
    ['MENTOR', false, false],
    ['STUDENT', false, false],
    ['STUDENT', true, true],       // ADMIN bypass
    [undefined, true, true],
    [undefined, false, false],
  ])('role=%s isAdmin=%s → %s', (role, isAdmin, expected) => {
    expect(canEditClassSettings(role, isAdmin)).toBe(expected);
  });
});

describe('canManageMember', () => {
  it.each([
    // 매니저만 학생 변경/강퇴 허용 (INSTRUCTOR/ASSISTANT는 매니저 전용으로 변경)
    ['INSTRUCTOR', 'STUDENT', false, false],
    ['ASSISTANT', 'STUDENT', false, false],
    ['MANAGER', 'MENTOR', false, true],
    // 매니저 ↔ 매니저 → 불가
    ['INSTRUCTOR', 'INSTRUCTOR', false, false],
    ['INSTRUCTOR', 'ASSISTANT', false, false],
    ['MANAGER', 'MANAGER', false, false],
    // 학생이 변경 시도 → 불가
    ['STUDENT', 'STUDENT', false, false],
    // ADMIN은 INSTRUCTOR 대상도 허용 (더 이상 management 보호 대상 아님)
    ['STUDENT', 'INSTRUCTOR', true, true],
    ['STUDENT', 'STUDENT', true, true],
  ])('actor=%s target=%s isAdmin=%s → %s', (a, t, isAdmin, expected) => {
    expect(canManageMember(a, t, isAdmin)).toBe(expected);
  });
});
