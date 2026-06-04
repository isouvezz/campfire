/**
 * stt-autoscale 순수 함수 단위 테스트.
 * Redis/시간 의존 없음 — 전부 입력→출력 결정적.
 */
import { describe, expect, it } from 'vitest';
import { computeDesiredCount, applyScaleDownGuard } from './stt-autoscale';

describe('computeDesiredCount', () => {
  const base = { slotsPerContainer: 3, maxContainers: 4, warmSpareSlots: 3 };

  it('강의 0개 — 베이스 1대만 (스페어가 베이스 여유로 흡수)', () => {
    expect(computeDesiredCount({ ...base, activeClasses: 0 })).toBe(1);
  });

  it('강의가 베이스 용량(3)에 차면 미리 2대', () => {
    expect(computeDesiredCount({ ...base, activeClasses: 3 })).toBe(2);
  });

  it('강의 6개 — 3대', () => {
    expect(computeDesiredCount({ ...base, activeClasses: 6 })).toBe(3);
  });

  it('M(4) 천장 — 강의 100개여도 4대', () => {
    expect(computeDesiredCount({ ...base, activeClasses: 100 })).toBe(4);
  });

  it('최소 1대 보장', () => {
    expect(computeDesiredCount({ ...base, activeClasses: 0, warmSpareSlots: 0 })).toBe(1);
  });

  it('slotsPerContainer 0 방어 — 0으로 나누지 않음', () => {
    expect(
      computeDesiredCount({ activeClasses: 2, slotsPerContainer: 0, maxContainers: 4, warmSpareSlots: 0 }),
    ).toBe(2);
  });
});

describe('applyScaleDownGuard', () => {
  const base = { busyContainerCount: 1, msSinceLastChange: 999_999, cooldownMs: 600_000 };

  it('스케일업은 쿨다운 무관 즉시 허용', () => {
    expect(applyScaleDownGuard({ ...base, proposedCount: 3, currentRunningCount: 1 })).toBe(3);
  });

  it('쿨다운 미경과 — 현재 유지(감축 보류)', () => {
    expect(
      applyScaleDownGuard({ ...base, proposedCount: 1, currentRunningCount: 3, msSinceLastChange: 1000 }),
    ).toBe(3);
  });

  it('쿨다운 경과 — 한 번에 1대만 감축', () => {
    expect(applyScaleDownGuard({ ...base, proposedCount: 1, currentRunningCount: 3 })).toBe(2);
  });

  it('바쁜 컨테이너 수 미만으로는 절대 감축 안 함', () => {
    expect(
      applyScaleDownGuard({ ...base, proposedCount: 1, currentRunningCount: 3, busyContainerCount: 3 }),
    ).toBe(3);
  });

  it('최소 1대 보장', () => {
    expect(
      applyScaleDownGuard({ ...base, proposedCount: 0, currentRunningCount: 1, busyContainerCount: 0 }),
    ).toBe(1);
  });
});
