import { describe, it, expect } from 'vitest';
import { SPATIAL_DEFAULTS } from './spatial-defaults';

describe('SPATIAL_DEFAULTS', () => {
  it('맵 크기·청취 거리·이동 속도 상수 노출', () => {
    expect(SPATIAL_DEFAULTS.mapWidth).toBe(3200);
    expect(SPATIAL_DEFAULTS.mapHeight).toBe(3200);
    expect(SPATIAL_DEFAULTS.maxHearableDistance).toBe(300);
    expect(SPATIAL_DEFAULTS.moveSpeedPxPerSec).toBe(350);
    expect(SPATIAL_DEFAULTS.spawnMargin).toBe(50);
    expect(SPATIAL_DEFAULTS.hysteresisIn).toBe(280);
    expect(SPATIAL_DEFAULTS.hysteresisOut).toBe(320);
    expect(SPATIAL_DEFAULTS.panner.refDistance).toBe(120);
    expect(SPATIAL_DEFAULTS.panner.maxDistance).toBe(600);
  });

  it('walkableBounds — 경계 영역 상수 노출', () => {
    const b = SPATIAL_DEFAULTS.walkableBounds;
    expect(b).toBeDefined();
    expect(typeof b.minX).toBe('number');
    expect(typeof b.maxX).toBe('number');
    expect(typeof b.minY).toBe('number');
    expect(typeof b.maxY).toBe('number');
    expect(b.minX).toBeLessThan(b.maxX);
    expect(b.minY).toBeLessThan(b.maxY);
  });
});
