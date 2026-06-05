import { describe, it, expect } from 'vitest';
import { mergeAllSubscribers } from './all-fanout.js';

describe('mergeAllSubscribers', () => {
  it('멘션 수신자에 ALL 구독자를 합집합(중복 제거)', () => {
    expect(mergeAllSubscribers(['a', 'b'], ['b', 'c']).sort()).toEqual(['a', 'b', 'c']);
  });
  it('ALL 구독자 없으면 멘션 수신자 그대로', () => {
    expect(mergeAllSubscribers(['a'], []).sort()).toEqual(['a']);
  });
  it('멘션 없고 ALL만 있으면 ALL 구독자', () => {
    expect(mergeAllSubscribers([], ['x', 'y']).sort()).toEqual(['x', 'y']);
  });
});
