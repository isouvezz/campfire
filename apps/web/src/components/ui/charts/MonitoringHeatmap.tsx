'use client';

import { useTheme } from 'next-themes';
import type { HeatmapBucketDto } from '@campfire/shared';
import { getChartTheme } from './recharts-theme';
import { EmptyChart } from './EmptyChart';

const DAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'] as const;
const DAY_FULL_LABELS = [
  '일요일',
  '월요일',
  '화요일',
  '수요일',
  '목요일',
  '금요일',
  '토요일',
] as const;
const HOUR_TICKS = [0, 6, 12, 18] as const;

const CELL_SIZE = 22;
const CELL_GAP = 2;
const LEFT_LABEL_WIDTH = 28;
const TOP_LABEL_HEIGHT = 16;
const COLS = 24;
const ROWS = 7;

const GRID_WIDTH = COLS * (CELL_SIZE + CELL_GAP) - CELL_GAP;
const GRID_HEIGHT = ROWS * (CELL_SIZE + CELL_GAP) - CELL_GAP;
const TOTAL_WIDTH = LEFT_LABEL_WIDTH + GRID_WIDTH;
const TOTAL_HEIGHT = TOP_LABEL_HEIGHT + GRID_HEIGHT;

export interface MonitoringHeatmapProps {
  buckets: HeatmapBucketDto[];
  className?: string;
}

/** Format duration seconds as Korean (e.g. "2시간 30분"). */
export function formatHeatmapDuration(durationSec: number): string {
  if (durationSec <= 0) return '0분';
  const totalMin = Math.floor(durationSec / 60);
  if (totalMin === 0) return '0분';
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}분`;
  if (m === 0) return `${h}시간`;
  return `${h}시간 ${m}분`;
}

/** index into HEATMAP_SCALE based on durationSec / max ratio (0 → 0, max → 6). */
export function pickHeatmapColorIndex(durationSec: number, maxSec: number): number {
  if (durationSec <= 0 || maxSec <= 0) return 0;
  const ratio = durationSec / maxSec;
  const idx = Math.floor(ratio * 6);
  if (idx < 0) return 0;
  if (idx > 6) return 6;
  return idx;
}

export function MonitoringHeatmap({ buckets, className }: MonitoringHeatmapProps) {
  const { resolvedTheme } = useTheme();
  const { HEATMAP_SCALE, CHART_COLORS } = getChartTheme(resolvedTheme === 'dark');

  if (!buckets || buckets.length === 0) {
    return <EmptyChart message="해당 기간 활동 없음" />;
  }

  // Index buckets by (dayOfWeek, hour) and find max
  const lookup = new Map<string, number>();
  let maxSec = 0;
  for (const b of buckets) {
    const key = `${b.dayOfWeek}-${b.hour}`;
    lookup.set(key, b.durationSec);
    if (b.durationSec > maxSec) maxSec = b.durationSec;
  }

  return (
    <div className={className} data-testid="monitoring-heatmap">
      <svg
        width="100%"
        height={TOTAL_HEIGHT}
        viewBox={`0 0 ${TOTAL_WIDTH} ${TOTAL_HEIGHT}`}
        preserveAspectRatio="xMidYMin meet"
        role="img"
        aria-label="요일·시간대별 활동 히트맵"
      >
        {/* Top hour labels */}
        {HOUR_TICKS.map((h) => {
          const x = LEFT_LABEL_WIDTH + h * (CELL_SIZE + CELL_GAP) + CELL_SIZE / 2;
          return (
            <text
              key={`hr-${h}`}
              x={x}
              y={TOP_LABEL_HEIGHT - 4}
              fill={CHART_COLORS.axis}
              fontSize={10}
              textAnchor="middle"
            >
              {h}
            </text>
          );
        })}

        {/* Day-of-week labels + cells */}
        {DAY_LABELS.map((label, dow) => {
          const rowY = TOP_LABEL_HEIGHT + dow * (CELL_SIZE + CELL_GAP);
          return (
            <g key={`row-${dow}`}>
              <text
                x={LEFT_LABEL_WIDTH - 6}
                y={rowY + CELL_SIZE / 2 + 4}
                fill={CHART_COLORS.axis}
                fontSize={10}
                textAnchor="end"
              >
                {label}
              </text>
              {Array.from({ length: COLS }, (_, hour) => {
                const dur = lookup.get(`${dow}-${hour}`) ?? 0;
                const colorIdx = pickHeatmapColorIndex(dur, maxSec);
                const fill = HEATMAP_SCALE[colorIdx];
                const x = LEFT_LABEL_WIDTH + hour * (CELL_SIZE + CELL_GAP);
                return (
                  <rect
                    key={`cell-${dow}-${hour}`}
                    data-testid={`heatmap-cell-${dow}-${hour}`}
                    data-color-index={colorIdx}
                    data-duration-sec={dur}
                    x={x}
                    y={rowY}
                    width={CELL_SIZE}
                    height={CELL_SIZE}
                    rx={3}
                    ry={3}
                    fill={fill}
                  >
                    <title>{`${DAY_FULL_LABELS[dow]} ${hour}시 — ${formatHeatmapDuration(dur)}`}</title>
                  </rect>
                );
              })}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
