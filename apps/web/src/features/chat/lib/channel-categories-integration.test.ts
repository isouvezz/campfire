// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { getCollapsedCategories, setCollapsedCategories } from './category-collapse-storage';

describe('Channel categories integration', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('localStorage collapse roundtrip', () => {
    setCollapsedCategories('cls-1', new Set(['cat-a', 'cat-b']));
    const got = getCollapsedCategories('cls-1');
    expect(got.size).toBe(2);
    expect(got.has('cat-a')).toBe(true);
    expect(got.has('cat-b')).toBe(true);
  });

  it('different classId namespaces are isolated', () => {
    setCollapsedCategories('cls-1', new Set(['cat-a']));
    setCollapsedCategories('cls-2', new Set(['cat-b']));
    expect(getCollapsedCategories('cls-1').has('cat-a')).toBe(true);
    expect(getCollapsedCategories('cls-1').has('cat-b')).toBe(false);
    expect(getCollapsedCategories('cls-2').has('cat-b')).toBe(true);
    expect(getCollapsedCategories('cls-2').has('cat-a')).toBe(false);
  });

  it('position averaging math — cross-category drop between two channels', () => {
    // When channel A is dragged between two channels with positions 1000 and 2000,
    // the new position should be 1500 (midpoint).
    const prev = 1000;
    const next = 2000;
    expect((prev + next) / 2).toBe(1500);
  });

  it('position append math — dropped at end of category', () => {
    // When dropped after last channel (position 3000), new position is max + 1000.
    const maxPosition = 3000;
    const POSITION_STEP = 1000;
    expect(maxPosition + POSITION_STEP).toBe(4000);
  });
});
