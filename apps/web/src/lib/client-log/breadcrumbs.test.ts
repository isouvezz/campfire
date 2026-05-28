// @vitest-environment node
import { describe, it, expect, beforeEach } from 'vitest';
import { pushBreadcrumb, getBreadcrumbs, _resetBreadcrumbs } from './breadcrumbs';

describe('breadcrumbs ring buffer', () => {
  beforeEach(() => _resetBreadcrumbs());

  it('push 후 조회되며 t가 부여됨', () => {
    pushBreadcrumb({ type: 'navigation', label: '/a' });
    const out = getBreadcrumbs();
    expect(out).toHaveLength(1);
    expect(out[0]!.label).toBe('/a');
    expect(typeof out[0]!.t).toBe('number');
  });

  it('최대 20개로 제한 (가장 오래된 것 drop)', () => {
    for (let i = 0; i < 25; i++) pushBreadcrumb({ type: 'log', label: `e${i}` });
    const out = getBreadcrumbs();
    expect(out).toHaveLength(20);
    expect(out[0]!.label).toBe('e5');
    expect(out[19]!.label).toBe('e24');
  });

  it('getBreadcrumbs는 복사본 반환 (외부 변경 불가)', () => {
    pushBreadcrumb({ type: 'log', label: 'x' });
    getBreadcrumbs().push({ t: 0, type: 'log', label: 'mutated' });
    expect(getBreadcrumbs()).toHaveLength(1);
  });
});
