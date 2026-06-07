// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import type { HeatmapBucketDto } from '@campfire/shared';
import {
  MonitoringHeatmap,
  formatHeatmapDuration,
  pickHeatmapColorIndex,
} from './MonitoringHeatmap';
import { getChartTheme } from './recharts-theme';

afterEach(() => cleanup());

// 테스트는 ThemeProvider 밖에서 렌더 → useTheme().resolvedTheme=undefined → 라이트 스케일로 그려짐.
// 인덱스→색 매핑(로직)을 검증하므로 실제 렌더 테마(라이트) 스케일과 비교한다.
const { HEATMAP_SCALE } = getChartTheme(false);

describe('MonitoringHeatmap', () => {
  it('renders 7×24 cell grid (168 rects)', () => {
    const buckets: HeatmapBucketDto[] = [{ dayOfWeek: 1, hour: 14, durationSec: 3600 }];
    const { container } = render(<MonitoringHeatmap buckets={buckets} />);
    const cells = container.querySelectorAll('rect');
    expect(cells.length).toBe(7 * 24);
  });

  it('cell color matches HEATMAP_SCALE bucket for given durationSec', () => {
    // max=600s, cell at 300s → ratio 0.5 → floor(0.5*6) = 3 → HEATMAP_SCALE[3]
    const buckets: HeatmapBucketDto[] = [
      { dayOfWeek: 0, hour: 0, durationSec: 300 },
      { dayOfWeek: 6, hour: 23, durationSec: 600 },
    ];
    const { getByTestId } = render(<MonitoringHeatmap buckets={buckets} />);
    const midCell = getByTestId('heatmap-cell-0-0');
    expect(midCell.getAttribute('fill')).toBe(HEATMAP_SCALE[3]);
  });

  it('0건 (buckets=[]) renders EmptyChart with message', () => {
    const { getByText } = render(<MonitoringHeatmap buckets={[]} />);
    expect(getByText('해당 기간 활동 없음')).toBeTruthy();
  });

  it('tooltip on hover shows formatted Korean duration', () => {
    // 2h 30m = 9000s
    const buckets: HeatmapBucketDto[] = [{ dayOfWeek: 1, hour: 14, durationSec: 9000 }];
    const { getByTestId } = render(<MonitoringHeatmap buckets={buckets} />);
    const cell = getByTestId('heatmap-cell-1-14');
    const title = cell.querySelector('title');
    expect(title?.textContent).toBe('월요일 14시 — 2시간 30분');
  });

  it('max value cell gets last HEATMAP_SCALE color (index 6)', () => {
    const buckets: HeatmapBucketDto[] = [
      { dayOfWeek: 3, hour: 9, durationSec: 7200 }, // max
      { dayOfWeek: 2, hour: 5, durationSec: 1000 },
    ];
    const { getByTestId } = render(<MonitoringHeatmap buckets={buckets} />);
    const maxCell = getByTestId('heatmap-cell-3-9');
    expect(maxCell.getAttribute('fill')).toBe(HEATMAP_SCALE[6]);
    expect(maxCell.getAttribute('data-color-index')).toBe('6');
  });

  it('day-of-week labels Sunday=일, Monday=월 ... Saturday=토', () => {
    const buckets: HeatmapBucketDto[] = [{ dayOfWeek: 0, hour: 0, durationSec: 1 }];
    const { container } = render(<MonitoringHeatmap buckets={buckets} />);
    const texts = Array.from(container.querySelectorAll('text')).map((t) => t.textContent);
    // 7 day labels expected in order
    const dayLabels = ['일', '월', '화', '수', '목', '금', '토'];
    for (const label of dayLabels) {
      expect(texts).toContain(label);
    }
  });
});

describe('formatHeatmapDuration', () => {
  it('0 → "0분"', () => {
    expect(formatHeatmapDuration(0)).toBe('0분');
  });
  it('59s → "0분"', () => {
    expect(formatHeatmapDuration(59)).toBe('0분');
  });
  it('30분 → "30분"', () => {
    expect(formatHeatmapDuration(30 * 60)).toBe('30분');
  });
  it('1시간 → "1시간"', () => {
    expect(formatHeatmapDuration(3600)).toBe('1시간');
  });
  it('2시간 30분 → "2시간 30분"', () => {
    expect(formatHeatmapDuration(9000)).toBe('2시간 30분');
  });
});

describe('pickHeatmapColorIndex', () => {
  it('0 / anything → 0', () => {
    expect(pickHeatmapColorIndex(0, 1000)).toBe(0);
  });
  it('max=0 → 0', () => {
    expect(pickHeatmapColorIndex(100, 0)).toBe(0);
  });
  it('half of max → 3', () => {
    expect(pickHeatmapColorIndex(50, 100)).toBe(3);
  });
  it('equal to max → 6', () => {
    expect(pickHeatmapColorIndex(100, 100)).toBe(6);
  });
  it('slightly above max clamps to 6', () => {
    expect(pickHeatmapColorIndex(120, 100)).toBe(6);
  });
});
