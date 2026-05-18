// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, cleanup } from '@testing-library/react';
import type { TimeSeriesPointDto } from '@campfire/shared';
import {
  MonitoringTimeSeries,
  fillTimeSeriesRange,
  enumerateKstDates,
} from './MonitoringTimeSeries';

// jsdom lacks ResizeObserver and zero-sized boxes — recharts ResponsiveContainer needs both.
beforeAll(() => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  if (typeof globalThis.ResizeObserver === 'undefined') {
    (globalThis as unknown as { ResizeObserver: typeof ResizeObserverStub }).ResizeObserver =
      ResizeObserverStub;
  }
  // Force any element to report a usable size so ResponsiveContainer picks it up.
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() {
      return 600;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      return 300;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get() {
      return 600;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() {
      return 300;
    },
  });
  HTMLElement.prototype.getBoundingClientRect = function () {
    return {
      width: 600,
      height: 300,
      top: 0,
      left: 0,
      bottom: 300,
      right: 600,
      x: 0,
      y: 0,
      toJSON() {
        return {};
      },
    } as DOMRect;
  };
});

afterEach(() => cleanup());

// recharts ResponsiveContainer needs explicit container size in jsdom — wrap in fixed-size div.
function withSize(node: React.ReactNode) {
  return <div style={{ width: 600, height: 300 }}>{node}</div>;
}

describe('enumerateKstDates', () => {
  it('returns each KST day in [start, end)', () => {
    // 2026-05-10 KST (== 2026-05-09T15:00:00Z) → 2026-05-13 KST (excl)
    const dates = enumerateKstDates('2026-05-09T15:00:00.000Z', '2026-05-12T15:00:00.000Z');
    expect(dates).toEqual(['2026-05-10', '2026-05-11', '2026-05-12']);
  });
  it('empty when end <= start', () => {
    expect(enumerateKstDates('2026-05-10T00:00:00Z', '2026-05-10T00:00:00Z')).toEqual([]);
  });
});

describe('fillTimeSeriesRange', () => {
  it('range fill adds missing dates with 0 values', () => {
    const points: TimeSeriesPointDto[] = [
      { date: '2026-05-11', durationSec: 600, uniqueUsers: 5 },
    ];
    const filled = fillTimeSeriesRange(
      points,
      '2026-05-09T15:00:00.000Z',
      '2026-05-12T15:00:00.000Z',
    );
    expect(filled.map((p) => p.date)).toEqual(['2026-05-10', '2026-05-11', '2026-05-12']);
    expect(filled[0]).toEqual({ date: '2026-05-10', durationSec: 0, durationMin: 0, uniqueUsers: 0 });
    expect(filled[1]).toEqual({ date: '2026-05-11', durationSec: 600, durationMin: 10, uniqueUsers: 5 });
    expect(filled[2]).toEqual({ date: '2026-05-12', durationSec: 0, durationMin: 0, uniqueUsers: 0 });
  });

  it('durationSec → durationMin (Math.round)', () => {
    const points: TimeSeriesPointDto[] = [
      { date: '2026-05-10', durationSec: 29, uniqueUsers: 1 }, // <30s → 0min
      { date: '2026-05-11', durationSec: 30, uniqueUsers: 1 }, // 30s → 1min
      { date: '2026-05-12', durationSec: 90, uniqueUsers: 1 }, // 90s → 2min (round)
    ];
    const filled = fillTimeSeriesRange(
      points,
      '2026-05-09T15:00:00.000Z',
      '2026-05-12T15:00:00.000Z',
    );
    expect(filled[0]?.durationMin).toBe(0);
    expect(filled[1]?.durationMin).toBe(1);
    expect(filled[2]?.durationMin).toBe(2);
  });
});

describe('MonitoringTimeSeries', () => {
  it('renders LineChart with two lines', () => {
    const points: TimeSeriesPointDto[] = [
      { date: '2026-05-10', durationSec: 600, uniqueUsers: 3 },
      { date: '2026-05-11', durationSec: 1200, uniqueUsers: 5 },
      { date: '2026-05-12', durationSec: 1800, uniqueUsers: 7 },
    ];
    const { container } = render(
      withSize(
        <MonitoringTimeSeries
          points={points}
          rangeStart="2026-05-09T15:00:00.000Z"
          rangeEnd="2026-05-12T15:00:00.000Z"
        />,
      ),
    );
    // recharts renders Lines as <path class="recharts-line-curve">
    const lineCurves = container.querySelectorAll('path.recharts-line-curve');
    expect(lineCurves.length).toBe(2);
  });

  it('all-zero (after fill) → EmptyChart', () => {
    const { getByText } = render(
      <MonitoringTimeSeries
        points={[]}
        rangeStart="2026-05-09T15:00:00.000Z"
        rangeEnd="2026-05-12T15:00:00.000Z"
      />,
    );
    expect(getByText('해당 기간 활동 없음')).toBeTruthy();
  });

  it('all-zero filled (points have 0 values) → EmptyChart', () => {
    const points: TimeSeriesPointDto[] = [{ date: '2026-05-11', durationSec: 0, uniqueUsers: 0 }];
    const { getByText } = render(
      <MonitoringTimeSeries
        points={points}
        rangeStart="2026-05-09T15:00:00.000Z"
        rangeEnd="2026-05-12T15:00:00.000Z"
      />,
    );
    expect(getByText('해당 기간 활동 없음')).toBeTruthy();
  });

  it("'use client' directive present", () => {
    const path = resolve(__dirname, 'MonitoringTimeSeries.tsx');
    const source = readFileSync(path, 'utf8');
    expect(source.startsWith("'use client'")).toBe(true);
  });
});
