import { describe, it, expect } from 'vitest';
import { isValidGroupSlug } from '../group-permissions';

describe('isValidGroupSlug', () => {
  it('정상 케이스', () => {
    expect(isValidGroupSlug('a')).toBe(true);
    expect(isValidGroupSlug('cohort-7')).toBe(true);
    expect(isValidGroupSlug('group1')).toBe(true);
    expect(isValidGroupSlug('a1b2c3')).toBe(true);
    expect(isValidGroupSlug('a'.repeat(40))).toBe(true);
  });

  it('영문 대문자 거절', () => {
    expect(isValidGroupSlug('Cohort-7')).toBe(false);
    expect(isValidGroupSlug('GROUP')).toBe(false);
  });

  it('한글·특수문자 거절', () => {
    expect(isValidGroupSlug('조1')).toBe(false);
    expect(isValidGroupSlug('group_1')).toBe(false);
    expect(isValidGroupSlug('group!')).toBe(false);
    expect(isValidGroupSlug('group@1')).toBe(false);
  });

  it('하이픈 양끝 거절', () => {
    expect(isValidGroupSlug('-group')).toBe(false);
    expect(isValidGroupSlug('group-')).toBe(false);
    expect(isValidGroupSlug('-')).toBe(false);
  });

  it('빈 값/길이 초과 거절', () => {
    expect(isValidGroupSlug('')).toBe(false);
    expect(isValidGroupSlug('a'.repeat(41))).toBe(false);
  });

  it('non-string 거절', () => {
    // 런타임 안전성 검증 — 타입상 string만 받지만 외부 입력 가능성
    expect(isValidGroupSlug(null as unknown as string)).toBe(false);
    expect(isValidGroupSlug(undefined as unknown as string)).toBe(false);
    expect(isValidGroupSlug(123 as unknown as string)).toBe(false);
  });
});
