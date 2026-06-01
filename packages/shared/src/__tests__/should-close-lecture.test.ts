import { describe, it, expect } from 'vitest';
import { shouldCloseLecture } from '../role-presentation';

describe('shouldCloseLecture', () => {
  it('참가자가 없으면 닫는다', () => {
    expect(shouldCloseLecture([])).toBe(true);
  });
  it('남은 참가자가 전부 비모더레이터면 닫는다', () => {
    expect(shouldCloseLecture(['STUDENT', 'MENTOR'])).toBe(true);
  });
  it('모더레이터가 한 명이라도 남으면 닫지 않는다', () => {
    expect(shouldCloseLecture(['STUDENT', 'INSTRUCTOR'])).toBe(false);
    expect(shouldCloseLecture(['MANAGER'])).toBe(false);
    expect(shouldCloseLecture(['ASSISTANT'])).toBe(false);
  });
  it('undefined/null 역할은 모더레이터 아님으로 본다', () => {
    expect(shouldCloseLecture([undefined, null, 'STUDENT'])).toBe(true);
  });
});
