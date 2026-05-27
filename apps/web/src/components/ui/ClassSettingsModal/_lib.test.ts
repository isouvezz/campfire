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
    ['INSTRUCTOR', false, true],
    ['ASSISTANT', false, true],
    ['MANAGER', false, true],
    ['MENTOR', false, false],
    ['STUDENT', false, false],
    ['STUDENT', true, true],     // ADMIN bypass
    [undefined, true, true],
    [undefined, false, false],
  ])('role=%s isAdmin=%s → %s', (role, isAdmin, expected) => {
    expect(canEditClassSettings(role, isAdmin)).toBe(expected);
  });
});

describe('canManageMember', () => {
  it.each([
    // 매니지먼트가 학생 변경/강퇴 → 허용
    ['INSTRUCTOR', 'STUDENT', false, true],
    ['ASSISTANT', 'STUDENT', false, true],
    ['MANAGER', 'MENTOR', false, true],
    // 매니지먼트 ↔ 매니지먼트 → 불가
    ['INSTRUCTOR', 'INSTRUCTOR', false, false],
    ['INSTRUCTOR', 'ASSISTANT', false, false],
    ['MANAGER', 'MANAGER', false, false],
    // 학생이 변경 시도 → 불가
    ['STUDENT', 'STUDENT', false, false],
    // ADMIN도 매니지먼트는 admin 페이지로 안내
    ['STUDENT', 'INSTRUCTOR', true, false],
    ['STUDENT', 'STUDENT', true, true],
  ])('actor=%s target=%s isAdmin=%s → %s', (a, t, isAdmin, expected) => {
    expect(canManageMember(a, t, isAdmin)).toBe(expected);
  });
});
