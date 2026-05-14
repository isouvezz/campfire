export interface Vec2 { x: number; y: number; }

export function distance(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

export function randomSpawn(width: number, height: number, margin: number): Vec2 {
  const x = margin + Math.random() * (width - 2 * margin);
  const y = margin + Math.random() * (height - 2 * margin);
  return { x, y };
}

export interface WalkableBounds { minX: number; maxX: number; minY: number; maxY: number; }

export function randomSpawnInBounds(bounds: WalkableBounds): Vec2 {
  const x = bounds.minX + Math.random() * (bounds.maxX - bounds.minX);
  const y = bounds.minY + Math.random() * (bounds.maxY - bounds.minY);
  return { x, y };
}

export function clampToWalkable(pos: Vec2, bounds: WalkableBounds): Vec2 {
  return {
    x: Math.max(bounds.minX, Math.min(bounds.maxX, pos.x)),
    y: Math.max(bounds.minY, Math.min(bounds.maxY, pos.y)),
  };
}

/**
 * Hysteresis: in 임계값 안쪽이면 true 반환, out 임계값 바깥쪽이면 false 반환,
 * 사이 영역은 직전 상태 유지 — subscribe toggle bouncing 방지.
 */
export function shouldHear(dist: number, wasHearing: boolean, hystIn: number, hystOut: number): boolean {
  if (dist <= hystIn) return true;
  if (dist >= hystOut) return false;
  return wasHearing;
}
