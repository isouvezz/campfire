import { describe, it, expect } from 'vitest';
import { computeUnreadJump } from './unread-jump';

const H = 100;

describe('computeUnreadJump', () => {
  it('빈 목록 → 둘 다 null', () => {
    expect(computeUnreadJump([], { height: H })).toEqual({ aboveIndex: null, belowIndex: null });
  });
  it('모두 뷰포트 안 → 둘 다 null', () => {
    const items = [{ top: 10, bottom: 30 }, { top: 40, bottom: 60 }];
    expect(computeUnreadJump(items, { height: H })).toEqual({ aboveIndex: null, belowIndex: null });
  });
  it('위로 벗어남(bottom<=0) → aboveIndex = bottom 최대(가장 가까운)', () => {
    const items = [{ top: -200, bottom: -150 }, { top: -40, bottom: -10 }];
    expect(computeUnreadJump(items, { height: H })).toEqual({ aboveIndex: 1, belowIndex: null });
  });
  it('아래로 벗어남(top>=height) → belowIndex = top 최소(가장 가까운)', () => {
    const items = [{ top: 300, bottom: 330 }, { top: 110, bottom: 140 }];
    expect(computeUnreadJump(items, { height: H })).toEqual({ aboveIndex: null, belowIndex: 1 });
  });
  it('위·아래 동시 → 각각 해당 index', () => {
    const items = [{ top: -30, bottom: -5 }, { top: 20, bottom: 50 }, { top: 120, bottom: 150 }];
    expect(computeUnreadJump(items, { height: H })).toEqual({ aboveIndex: 0, belowIndex: 2 });
  });
  it('경계: 일부만 보이는 항목은 벗어남 아님', () => {
    const items = [{ top: -10, bottom: 5 }, { top: 95, bottom: 110 }];
    expect(computeUnreadJump(items, { height: H })).toEqual({ aboveIndex: null, belowIndex: null });
  });
});
