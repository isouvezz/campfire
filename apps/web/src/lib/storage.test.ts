// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { safeLocalStorage, safeSessionStorage } from './storage';

describe('safeLocalStorage / safeSessionStorage', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('localStorage set/get/remove 라운드트립', () => {
    expect(safeLocalStorage.getItem('k')).toBeNull();
    safeLocalStorage.setItem('k', 'v');
    expect(safeLocalStorage.getItem('k')).toBe('v');
    safeLocalStorage.removeItem('k');
    expect(safeLocalStorage.getItem('k')).toBeNull();
  });

  it('sessionStorage set/get/remove 라운드트립', () => {
    expect(safeSessionStorage.getItem('s')).toBeNull();
    safeSessionStorage.setItem('s', '1');
    expect(safeSessionStorage.getItem('s')).toBe('1');
    safeSessionStorage.removeItem('s');
    expect(safeSessionStorage.getItem('s')).toBeNull();
  });

  it('두 스토리지는 독립적이다', () => {
    safeLocalStorage.setItem('x', 'local');
    safeSessionStorage.setItem('x', 'session');
    expect(safeLocalStorage.getItem('x')).toBe('local');
    expect(safeSessionStorage.getItem('x')).toBe('session');
  });
});
