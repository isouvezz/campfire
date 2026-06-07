'use client';

import type { TimeSeriesPointDto } from '@campfire/shared';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
  Legend,
} from 'recharts';
import { useTheme } from 'next-themes';
import { getChartTheme } from './recharts-theme';
import { EmptyChart } from './EmptyChart';

export interface MonitoringTimeSeriesProps {
  points: TimeSeriesPointDto[];
  /** ISO timestamp (inclusive lower bound, KST date used) */
  rangeStart: string;
  /** ISO timestamp (exclusive upper bound, KST date used) */
  rangeEnd: string;
  className?: string;
}

interface FilledPoint {
  date: string;
  durationSec: number;
  durationMin: number;
  uniqueUsers: number;
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** Return YYYY-MM-DD in KST for a given ISO/Date input. */
function toKstDateString(input: string | Date): string {
  const d = typeof input === 'string' ? new Date(input) : input;
  const kst = new Date(d.getTime() + KST_OFFSET_MS);
  return kst.toISOString().slice(0, 10);
}

/** Generate KST YYYY-MM-DD strings for every day in [start, end). */
export function enumerateKstDates(rangeStart: string, rangeEnd: string): string[] {
  const start = new Date(rangeStart);
  const end = new Date(rangeEnd);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
  if (end <= start) return [];

  // Floor start to KST midnight by shifting into KST, truncating, shifting back
  const startKstMs = start.getTime() + KST_OFFSET_MS;
  const startKstMidnight = Math.floor(startKstMs / ONE_DAY_MS) * ONE_DAY_MS;
  const startUtcMs = startKstMidnight - KST_OFFSET_MS;

  const out: string[] = [];
  for (let ts = startUtcMs; ts < end.getTime(); ts += ONE_DAY_MS) {
    out.push(toKstDateString(new Date(ts)));
  }
  return out;
}

/** Fill missing dates with 0 values + convert durationSec → durationMin. */
export function fillTimeSeriesRange(
  points: TimeSeriesPointDto[],
  rangeStart: string,
  rangeEnd: string,
): FilledPoint[] {
  const lookup = new Map<string, TimeSeriesPointDto>();
  for (const p of points) {
    lookup.set(p.date, p);
  }
  const dates = enumerateKstDates(rangeStart, rangeEnd);
  return dates.map((date) => {
    const existing = lookup.get(date);
    const durationSec = existing?.durationSec ?? 0;
    return {
      date,
      durationSec,
      durationMin: Math.round(durationSec / 60),
      uniqueUsers: existing?.uniqueUsers ?? 0,
    };
  });
}

export function MonitoringTimeSeries({
  points,
  rangeStart,
  rangeEnd,
  className,
}: MonitoringTimeSeriesProps) {
  const { resolvedTheme } = useTheme();
  const { CHART_COLORS, COMMON_AXIS_PROPS } = getChartTheme(resolvedTheme === 'dark');
  const filled = fillTimeSeriesRange(points, rangeStart, rangeEnd);
  const allZero = filled.every((p) => p.durationSec === 0 && p.uniqueUsers === 0);
  if (filled.length === 0 || allZero) {
    return <EmptyChart message="해당 기간 활동 없음" />;
  }

  return (
    <div className={className} data-testid="monitoring-timeseries" style={{ width: '100%', height: '100%' }}>
      <ResponsiveContainer width="100%" height="100%" minHeight={240}>
        <LineChart data={filled} margin={{ top: 12, right: 24, bottom: 8, left: 8 }}>
          <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
          <XAxis dataKey="date" {...COMMON_AXIS_PROPS} />
          <YAxis
            yAxisId="left"
            {...COMMON_AXIS_PROPS}
            label={{
              value: '분',
              angle: -90,
              position: 'insideLeft',
              fill: CHART_COLORS.axis,
              fontSize: 11,
            }}
          />
          <YAxis
            yAxisId="right"
            orientation="right"
            {...COMMON_AXIS_PROPS}
            allowDecimals={false}
            label={{
              value: '명',
              angle: 90,
              position: 'insideRight',
              fill: CHART_COLORS.axis,
              fontSize: 11,
            }}
          />
          <Tooltip
            contentStyle={{
              backgroundColor: CHART_COLORS.tooltipBg,
              border: `1px solid ${CHART_COLORS.tooltipBorder}`,
              color: CHART_COLORS.text,
              fontSize: 12,
            }}
            labelStyle={{ color: CHART_COLORS.text }}
            itemStyle={{ color: CHART_COLORS.text }}
          />
          <Legend wrapperStyle={{ color: CHART_COLORS.text, fontSize: 12 }} />
          <Line
            yAxisId="left"
            type="monotone"
            dataKey="durationMin"
            name="체류 (분)"
            stroke={CHART_COLORS.primary}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4 }}
          />
          <Line
            yAxisId="right"
            type="monotone"
            dataKey="uniqueUsers"
            name="활동 사용자"
            stroke={CHART_COLORS.secondary}
            strokeWidth={2}
            dot={false}
            activeDot={{ r: 4 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
