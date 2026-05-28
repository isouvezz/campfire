import { LIMITS } from './types';
import type { Breadcrumb } from './types';

const buffer: Breadcrumb[] = [];

export function pushBreadcrumb(b: Omit<Breadcrumb, 't'>): void {
  buffer.push({ t: Date.now(), ...b });
  if (buffer.length > LIMITS.breadcrumbs) buffer.splice(0, buffer.length - LIMITS.breadcrumbs);
}

export function getBreadcrumbs(): Breadcrumb[] {
  return buffer.slice();
}

// 테스트 전용 리셋.
export function _resetBreadcrumbs(): void {
  buffer.length = 0;
}
