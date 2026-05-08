import { describe, expect, it } from 'vitest';
import { formatBytes, loadColor, pctColor, recCapacityClasses } from './_lib';

describe('formatBytes', () => {
  it('returns em-dash for null and non-finite', () => {
    expect(formatBytes(null)).toBe('—');
    expect(formatBytes(NaN)).toBe('—');
    expect(formatBytes(Infinity)).toBe('—');
  });

  it('formats bytes under 1KiB as raw bytes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1023)).toBe('1023 B');
  });

  it('formats KiB / MiB / GiB at unit boundaries', () => {
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 ** 2)).toBe('1.0 MB');
    expect(formatBytes(1024 ** 3)).toBe('1.0 GB');
    expect(formatBytes(2.5 * 1024 ** 3)).toBe('2.5 GB');
  });
});

describe('loadColor', () => {
  it('returns zinc for null', () => {
    expect(loadColor(null)).toBe('text-zinc-400');
  });

  it('uses default 2 vCPU thresholds when cpus omitted', () => {
    // load < 0.8*2=1.6 → green
    expect(loadColor(1.5)).toBe('text-green-400');
    // 1.6 <= load <= 1.5*2=3 → yellow
    expect(loadColor(2.0)).toBe('text-yellow-400');
    // load > 3 → red
    expect(loadColor(3.5)).toBe('text-red-400');
  });

  it('scales thresholds with cpus argument', () => {
    // 16 vCPU: warn at >12.8, crit at >24
    expect(loadColor(10, 16)).toBe('text-green-400');
    expect(loadColor(15, 16)).toBe('text-yellow-400');
    expect(loadColor(25, 16)).toBe('text-red-400');
  });
});

describe('pctColor', () => {
  it('returns zinc for null', () => {
    expect(pctColor(null)).toBe('text-zinc-400');
  });

  it('uses 70/85 thresholds', () => {
    expect(pctColor(0)).toBe('text-green-400');
    expect(pctColor(69.9)).toBe('text-green-400');
    expect(pctColor(70)).toBe('text-yellow-400');
    expect(pctColor(84.9)).toBe('text-yellow-400');
    expect(pctColor(85)).toBe('text-red-400');
    expect(pctColor(100)).toBe('text-red-400');
  });
});

describe('recCapacityClasses', () => {
  it('returns green pair under 70%', () => {
    expect(recCapacityClasses(0)).toEqual({ bg: 'bg-green-500', text: 'text-green-400' });
    expect(recCapacityClasses(69)).toEqual({ bg: 'bg-green-500', text: 'text-green-400' });
  });

  it('returns yellow pair at 70~99%', () => {
    expect(recCapacityClasses(70)).toEqual({ bg: 'bg-yellow-500', text: 'text-yellow-400' });
    expect(recCapacityClasses(99)).toEqual({ bg: 'bg-yellow-500', text: 'text-yellow-400' });
  });

  it('returns red pair at 100%+ (saturation)', () => {
    expect(recCapacityClasses(100)).toEqual({ bg: 'bg-red-500', text: 'text-red-400' });
    expect(recCapacityClasses(150)).toEqual({ bg: 'bg-red-500', text: 'text-red-400' });
  });
});
