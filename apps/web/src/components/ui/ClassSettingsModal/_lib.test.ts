import { describe, it, expect } from 'vitest';
import { canEditClassSettings, TAB_IDS } from './_lib';

describe('TAB_IDS', () => {
  it('TAB_IDS includes auto-messages and matches current tab count', () => {
    expect(TAB_IDS).toContain('auto-messages');
    expect(TAB_IDS).toContain('reports'); // 신고함(UGC 안전) 탭 추가
    expect(TAB_IDS).toContain('channels'); // 채널 비활성화 탭 추가
    // lounge 비활성 + 클래스 색상·공지 채널 탭 제거. 신고함+채널 탭 추가로 9개.
    expect(TAB_IDS).not.toContain('lounge');
    expect(TAB_IDS).not.toContain('color');
    expect(TAB_IDS).not.toContain('announcements');
    expect(TAB_IDS).toHaveLength(9);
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
