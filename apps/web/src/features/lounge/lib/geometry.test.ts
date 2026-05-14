import { describe, it, expect } from 'vitest';
import { distance, randomSpawn, shouldHear, randomSpawnInBounds, clampToWalkable } from './geometry';

describe('geometry', () => {
  it('distance — 유클리드 거리 계산', () => {
    expect(distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });

  it('randomSpawn — 안전 영역 안 임의 좌표', () => {
    for (let i = 0; i < 100; i++) {
      const p = randomSpawn(6400, 3600, 50);
      expect(p.x).toBeGreaterThanOrEqual(50);
      expect(p.x).toBeLessThanOrEqual(6350);
      expect(p.y).toBeGreaterThanOrEqual(50);
      expect(p.y).toBeLessThanOrEqual(3550);
    }
  });

  it('shouldHear — hysteresis: 임계값 안쪽이면 true, 바깥쪽이면 false, 사이 영역은 직전 상태 유지', () => {
    expect(shouldHear(250, false, 280, 320)).toBe(true);
    expect(shouldHear(350, true, 280, 320)).toBe(false);
    expect(shouldHear(300, false, 280, 320)).toBe(false);
    expect(shouldHear(300, true, 280, 320)).toBe(true);
  });

  it('randomSpawnInBounds — walkable 영역 안 임의 좌표', () => {
    const bounds = { minX: 200, maxX: 3000, minY: 200, maxY: 3000 };
    for (let i = 0; i < 100; i++) {
      const p = randomSpawnInBounds(bounds);
      expect(p.x).toBeGreaterThanOrEqual(200);
      expect(p.x).toBeLessThanOrEqual(3000);
      expect(p.y).toBeGreaterThanOrEqual(200);
      expect(p.y).toBeLessThanOrEqual(3000);
    }
  });

  it('clampToWalkable — bounds 밖 좌표를 경계로 클램프', () => {
    const bounds = { minX: 200, maxX: 3000, minY: 200, maxY: 3000 };
    expect(clampToWalkable({ x: 0, y: 0 }, bounds)).toEqual({ x: 200, y: 200 });
    expect(clampToWalkable({ x: 9999, y: 9999 }, bounds)).toEqual({ x: 3000, y: 3000 });
    expect(clampToWalkable({ x: 1000, y: 500 }, bounds)).toEqual({ x: 1000, y: 500 });
  });
});
