import { describe, it, expect } from 'vitest';
import { slugify } from './_slugify';

describe('slugify', () => {
  it('영문 이름 → 소문자 slug', () => {
    expect(slugify('Team Alpha')).toBe('team-alpha');
  });

  it('순수 한글 이름 → null (영숫자 없음)', () => {
    // 한글은 [a-z0-9-] 에 해당 없음 → null
    expect(slugify('디자인팀')).toBe(null);
    expect(slugify('조원들')).toBe(null);
  });

  it('한글+숫자 혼합 → 숫자 부분 보존', () => {
    // '1조'의 '1'은 [0-9]에 해당 → 'slugify'='1'
    expect(slugify('1조')).toBe('1');
  });

  it('영문+한글 혼합 → 영문 부분만 보존', () => {
    expect(slugify('team 조원')).toBe('team');
  });

  it('공백 → 하이픈', () => {
    expect(slugify('my team')).toBe('my-team');
  });

  it('연속 하이픈 축약', () => {
    expect(slugify('team--leads')).toBe('team-leads');
  });

  it('양끝 하이픈 제거', () => {
    expect(slugify('-team-')).toBe('team');
  });

  it('40자 클램프', () => {
    const long = 'a'.repeat(50);
    const result = slugify(long);
    expect(result).not.toBeNull();
    expect(result!.length).toBeLessThanOrEqual(40);
  });

  it('40자 클램프 후 경계 하이픈이 남지 않는다 (trim은 slice 이후)', () => {
    // 39 a + 공백 + tail → 'aaa...(39)-tail' → slice(0,40)='aaa...(39)-' → trim → 'aaa...(39)'
    const name = `${'a'.repeat(39)} tail`;
    const result = slugify(name);
    expect(result).toBe('a'.repeat(39));
    expect(result!.endsWith('-')).toBe(false);
  });

  it('빈 문자열 → null', () => {
    expect(slugify('')).toBeNull();
    expect(slugify('   ')).toBeNull();
  });

  it('숫자+문자 조합', () => {
    expect(slugify('team1')).toBe('team1');
    expect(slugify('2024 cohort')).toBe('2024-cohort');
  });
});
