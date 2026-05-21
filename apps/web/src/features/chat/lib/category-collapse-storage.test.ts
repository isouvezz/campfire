// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { getCollapsedCategories, setCollapsedCategories } from './category-collapse-storage';

describe('category-collapse-storage', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('returns empty set when no data', () => {
    expect(getCollapsedCategories('cls-1').size).toBe(0);
  });

  it('roundtrips a set', () => {
    setCollapsedCategories('cls-1', new Set(['a', 'b']));
    const got = getCollapsedCategories('cls-1');
    expect(got.has('a')).toBe(true);
    expect(got.has('b')).toBe(true);
  });

  it('returns empty set for malformed JSON', () => {
    window.localStorage.setItem('chat-sidebar-collapsed-categories:cls-1', '{not json');
    expect(getCollapsedCategories('cls-1').size).toBe(0);
  });

  it('isolates classIds', () => {
    setCollapsedCategories('cls-1', new Set(['a']));
    setCollapsedCategories('cls-2', new Set(['b']));
    expect(getCollapsedCategories('cls-1').has('a')).toBe(true);
    expect(getCollapsedCategories('cls-1').has('b')).toBe(false);
    expect(getCollapsedCategories('cls-2').has('b')).toBe(true);
  });
});
