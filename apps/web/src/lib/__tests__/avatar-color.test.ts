import { describe, it, expect } from 'vitest';
import { getAvatarColor, getAvatarInitial } from '@/lib/avatar-color';

describe('getAvatarColor', () => {
  it('returns bg-zinc-600 for empty string', () => {
    expect(getAvatarColor('')).toBe('bg-zinc-600');
  });

  it('returns bg-zinc-600 for null', () => {
    expect(getAvatarColor(null)).toBe('bg-zinc-600');
  });

  it('returns bg-zinc-600 for undefined', () => {
    expect(getAvatarColor(undefined)).toBe('bg-zinc-600');
  });

  it('returns the same color for the same userId (deterministic)', () => {
    const id = 'cuid_user_abc123';
    expect(getAvatarColor(id)).toBe(getAvatarColor(id));
  });

  it('returns a non-fallback color for non-empty userId', () => {
    expect(getAvatarColor('cuid_user_abc123')).not.toBe('bg-zinc-600');
    expect(getAvatarColor('a')).not.toBe('bg-zinc-600');
  });

  it('distributes across the palette (not all colors collide)', () => {
    const ids = Array.from({ length: 50 }, (_, i) => `user_${i}`);
    const colors = new Set(ids.map(getAvatarColor));
    expect(colors.size).toBeGreaterThanOrEqual(5);
  });
});

describe('getAvatarInitial', () => {
  it('returns uppercased first character', () => {
    expect(getAvatarInitial('jaehun')).toBe('J');
    expect(getAvatarInitial('ALICE')).toBe('A');
  });

  it('returns empty string for empty name', () => {
    expect(getAvatarInitial('')).toBe('');
  });
});
