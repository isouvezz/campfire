import { describe, it, expect } from 'vitest';
import { computeScore } from './score';

describe('computeScore', () => {
  it('returns 100 when all metrics are perfect', () => {
    const score = computeScore({
      typecheckErrors: 0,
      lintErrors: 0,
      lintWarnings: 0,
      runtimeConsoleErrors: 0,
      coveragePct: 100,
      visualDiffPct: 0,
      subjectiveScore: 100,
    });
    expect(score).toBeCloseTo(100, 1);
  });

  it('penalises typecheck errors at -10 each', () => {
    const score = computeScore({
      typecheckErrors: 2,
      lintErrors: 0, lintWarnings: 0,
      runtimeConsoleErrors: 0, coveragePct: 100,
      visualDiffPct: 0, subjectiveScore: 100,
    });
    // typecheck contributes 25%; 2 errors = -20 => 80 → contribution 20%; total = 95
    expect(score).toBeCloseTo(95, 1);
  });

  it('caps each metric at 0 minimum', () => {
    const score = computeScore({
      typecheckErrors: 1000,
      lintErrors: 1000, lintWarnings: 1000,
      runtimeConsoleErrors: 1000, coveragePct: 0,
      visualDiffPct: 100, subjectiveScore: 0,
    });
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThan(20);  // could be ~7 (only coverage and visual non-zero contributions)
  });

  it('weights match design spec §5.1', () => {
    // typecheck 25 + lint 15 + runtime 25 + coverage 15 + visual 10 + subjective 10 = 100
    // coverage uses non-linear scaling: 90%↑ = 100, linear below. So coveragePct=45 → score=50.
    const allHalfPerfect = computeScore({
      typecheckErrors: 5,    // 50
      lintErrors: 10, lintWarnings: 0,  // 50
      runtimeConsoleErrors: 2.5,  // 50 (2.5 * -20 = -50)
      coveragePct: 45,  // (45/90)*100 = 50
      visualDiffPct: 50,
      subjectiveScore: 50,
    });
    expect(allHalfPerfect).toBeCloseTo(50, 1);
  });
});
