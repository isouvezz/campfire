import { describe, it, expect } from 'vitest';
import { formatReactors } from '../format-reactors';

describe('formatReactors', () => {
  it('상대 1명', () => {
    expect(formatReactors(['안성민'], '정민경')).toBe('안성민');
  });
  it('본인 포함 → 나를 맨 앞에', () => {
    expect(formatReactors(['안성민', '정민경'], '정민경')).toBe('나, 안성민');
  });
  it('본인만', () => {
    expect(formatReactors(['정민경'], '정민경')).toBe('나');
  });
  it('currentUserName 없으면 이름 그대로', () => {
    expect(formatReactors(['안성민', '김강사'])).toBe('안성민, 김강사');
  });
  it('max 초과 시 "외 N명"으로 절단', () => {
    const users = Array.from({ length: 10 }, (_, i) => `u${i}`);
    expect(formatReactors(users, undefined, 8)).toBe('u0, u1, u2, u3, u4, u5, u6, u7 외 2명');
  });
  it('본인 + 다수: 나 먼저 + 절단 수는 전체 기준', () => {
    const users = ['정민경', ...Array.from({ length: 9 }, (_, i) => `u${i}`)];
    // 10명, max 8 → 나 + u0..u6(8명) + 외 2명
    expect(formatReactors(users, '정민경', 8)).toBe('나, u0, u1, u2, u3, u4, u5, u6 외 2명');
  });
  it('빈 배열 → 빈 문자열', () => {
    expect(formatReactors([])).toBe('');
  });
});
