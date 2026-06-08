import { describe, it, expect } from 'vitest';
import { formatReactors, formatReactionTooltip } from '../format-reactors';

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

describe('formatReactionTooltip — 전원 이름 나열(디코/슬랙식)', () => {
  it('본인 1명 → 내가', () => {
    expect(formatReactionTooltip(['정민경'], '✅', '정민경')).toBe('내가 ✅ 이모지로 반응했어요');
  });
  it('상대 1명 → OO님이', () => {
    expect(formatReactionTooltip(['안성민'], '✅', '정민경')).toBe('안성민님이 ✅ 이모지로 반응했어요');
  });
  it('다수 → "외 N명" 없이 전원 나열', () => {
    expect(formatReactionTooltip(['안성민', '정민경', '이준영'], '✅')).toBe('안성민님, 정민경님, 이준영님이 ✅ 이모지로 반응했어요');
  });
  it('본인 포함 다수 → 나 먼저 + 나머지 전원', () => {
    expect(formatReactionTooltip(['안성민', '정민경', '이준영'], '✅', '정민경')).toBe('나, 안성민님, 이준영님이 ✅ 이모지로 반응했어요');
  });
  it('빈 배열 → 빈 문자열', () => {
    expect(formatReactionTooltip([], '✅')).toBe('');
  });
});
