import { describe, it, expect } from 'vitest';
import { isInCurrentClass, isNotificationInScope } from '../notification-scope';

describe('isInCurrentClass', () => {
  it('같은 클래스 → true', () => {
    expect(isInCurrentClass('cls-1', 'cls-1')).toBe(true);
  });
  it('다른 클래스 → false (다른 클래스 알림 숨김)', () => {
    expect(isInCurrentClass('cls-OTHER', 'cls-1')).toBe(false);
  });
  it('currentClassId 없음 → 전부 통과(안전 폴백)', () => {
    expect(isInCurrentClass('cls-1', null)).toBe(true);
    expect(isInCurrentClass('cls-1', undefined)).toBe(true);
    expect(isInCurrentClass(null, null)).toBe(true);
  });
  it('itemClassId 없음 + 현재 클래스 지정됨 → false', () => {
    expect(isInCurrentClass(null, 'cls-1')).toBe(false);
    expect(isInCurrentClass(undefined, 'cls-1')).toBe(false);
  });
});

describe('isNotificationInScope', () => {
  it('DM은 클래스가 달라도 항상 표시', () => {
    expect(isNotificationInScope({ classId: 'cls-OTHER', channelType: 'DM' }, 'cls-1')).toBe(true);
  });
  it('비-DM은 현재 클래스 일치 시에만', () => {
    expect(isNotificationInScope({ classId: 'cls-1', channelType: 'TEXT' }, 'cls-1')).toBe(true);
    expect(isNotificationInScope({ classId: 'cls-OTHER', channelType: 'TEXT' }, 'cls-1')).toBe(false);
  });
  it('현재 클래스 없으면 비-DM도 전부 표시(폴백)', () => {
    expect(isNotificationInScope({ classId: 'cls-1', channelType: 'TEXT' }, null)).toBe(true);
  });
});
