'use client';

import type { ActivityReportMemberDto, DwellType } from '@campfire/shared';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  ResponsiveContainer,
  Cell,
  LabelList,
} from 'recharts';
import { CHART_COLORS, COMMON_AXIS_PROPS } from './recharts-theme';
import { EmptyChart } from './EmptyChart';

export interface MonitoringChannelPopularityProps {
  members: ActivityReportMemberDto[];
  /** topChannels 누적 후 상위 N (default 8). */
  topChannelLimit?: number;
  className?: string;
}

export interface TypeRow {
  type: DwellType;
  label: string;
  durationMin: number;
  fill: string;
}

export interface ChannelRow {
  channelId: string;
  channelName: string;
  durationMin: number;
}

const TYPE_ORDER: { type: DwellType; label: string }[] = [
  { type: 'CHAT_CHANNEL', label: '채팅 채널' },
  { type: 'VOICE_CHANNEL', label: '음성 채널' },
  { type: 'LOUNGE', label: '라운지' },
  { type: 'VIDEO_LECTURE', label: '화상 강의' },
  { type: 'DM', label: 'DM' },
];

const SEC_PER_MIN = 60;
const MS_PER_MIN = 60 * 1000;

/** "12분" or "1시간 30분" (rounded). */
export function formatPopularityDuration(durationMin: number): string {
  if (durationMin <= 0) return '0분';
  const h = Math.floor(durationMin / 60);
  const m = durationMin % 60;
  if (h === 0) return `${m}분`;
  if (m === 0) return `${h}시간`;
  return `${h}시간 ${m}분`;
}

/** Sum durations per DwellType across all members. Returns rows in TYPE_ORDER. */
export function buildTypeRows(members: ActivityReportMemberDto[]): TypeRow[] {
  // Use explicit per-type accumulators from the DTO. CHAT_CHANNEL has no dedicated
  // field on ActivityReportMemberDto, so it is derived as the remainder of
  // activityMs after subtracting voice/lounge/dm/video time. Negative results
  // (rounding skew, partial overlap) are clamped to 0.
  let chatSec = 0;
  let voiceSec = 0;
  let loungeSec = 0;
  let videoSec = 0;
  let dmSec = 0;

  for (const m of members) {
    const mVoice = m.voiceDurationSec ?? 0;
    const mLounge = m.loungeDurationSec ?? 0;
    const mDm = m.dmDurationSec ?? 0;
    const mVideo = (m.videoMs ?? 0) / 1000;
    const mTotal = (m.activityMs ?? 0) / 1000;
    const mChat = Math.max(0, mTotal - mVoice - mLounge - mDm - mVideo);
    chatSec += mChat;
    voiceSec += mVoice;
    loungeSec += mLounge;
    dmSec += mDm;
    videoSec += mVideo;
  }

  const secByType: Record<DwellType, number> = {
    CHAT_CHANNEL: chatSec,
    VOICE_CHANNEL: voiceSec,
    LOUNGE: loungeSec,
    VIDEO_LECTURE: videoSec,
    DM: dmSec,
  };

  return TYPE_ORDER.map(({ type, label }) => ({
    type,
    label,
    durationMin: Math.round(secByType[type] / SEC_PER_MIN),
    fill: CHART_COLORS[type],
  }));
}

/** Aggregate topChannels across members → sorted desc → take top N. */
export function buildChannelRows(
  members: ActivityReportMemberDto[],
  limit: number,
): ChannelRow[] {
  const lookup = new Map<string, { channelName: string; dwellMs: number }>();
  for (const m of members) {
    for (const ch of m.topChannels ?? []) {
      const existing = lookup.get(ch.channelId);
      if (existing) {
        existing.dwellMs += ch.dwellMs ?? 0;
      } else {
        lookup.set(ch.channelId, {
          channelName: ch.channelName,
          dwellMs: ch.dwellMs ?? 0,
        });
      }
    }
  }
  const rows: ChannelRow[] = Array.from(lookup.entries()).map(([channelId, v]) => ({
    channelId,
    channelName: v.channelName,
    durationMin: Math.round(v.dwellMs / MS_PER_MIN),
  }));
  rows.sort((a, b) => b.durationMin - a.durationMin);
  return rows.slice(0, limit);
}

function tooltipStyle() {
  return {
    backgroundColor: CHART_COLORS.tooltipBg,
    border: `1px solid ${CHART_COLORS.tooltipBorder}`,
    color: CHART_COLORS.text,
    fontSize: 12,
  } as const;
}

export function MonitoringChannelPopularity({
  members,
  topChannelLimit = 8,
  className,
}: MonitoringChannelPopularityProps) {
  const typeRows = buildTypeRows(members);
  const channelRows = buildChannelRows(members, topChannelLimit);

  const allTypeZero = typeRows.every((r) => r.durationMin === 0);
  const noChannels = channelRows.length === 0;
  if (allTypeZero && noChannels) {
    return <EmptyChart message="해당 기간 채널 활동 없음" />;
  }

  const typeHeight = 28 * typeRows.length + 40;
  const channelHeight = 28 * Math.max(channelRows.length, 1) + 40;

  return (
    <div
      className={className}
      data-testid="monitoring-channel-popularity"
      style={{ width: '100%' }}
    >
      <section data-testid="popularity-type-section">
        <h4 className="mb-1 text-xs font-medium text-zinc-300">유형별 누적 시간</h4>
        <div style={{ width: '100%', height: typeHeight }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              layout="vertical"
              data={typeRows}
              margin={{ top: 8, right: 56, bottom: 8, left: 16 }}
            >
              <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" horizontal={false} />
              <XAxis
                type="number"
                {...COMMON_AXIS_PROPS}
                tickFormatter={(v: number) => `${v}분`}
              />
              <YAxis
                type="category"
                dataKey="label"
                width={72}
                {...COMMON_AXIS_PROPS}
              />
              <Tooltip
                contentStyle={tooltipStyle()}
                labelStyle={{ color: CHART_COLORS.text }}
                itemStyle={{ color: CHART_COLORS.text }}
                formatter={(value: number) => [formatPopularityDuration(value), '체류']}
              />
              <Bar dataKey="durationMin" radius={[0, 4, 4, 0]}>
                {typeRows.map((row) => (
                  <Cell
                    key={row.type}
                    fill={row.fill}
                    data-testid={`popularity-type-cell-${row.type}`}
                  />
                ))}
                <LabelList
                  dataKey="durationMin"
                  position="right"
                  fill={CHART_COLORS.text}
                  fontSize={11}
                  formatter={(value: number) => formatPopularityDuration(value)}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section data-testid="popularity-channel-section" className="mt-4">
        <h4 className="mb-1 text-xs font-medium text-zinc-300">인기 채널 Top {topChannelLimit}</h4>
        {channelRows.length === 0 ? (
          <EmptyChart message="채널 활동 없음" />
        ) : (
          <div style={{ width: '100%', height: channelHeight }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                layout="vertical"
                data={channelRows}
                margin={{ top: 8, right: 56, bottom: 8, left: 16 }}
              >
                <CartesianGrid
                  stroke={CHART_COLORS.grid}
                  strokeDasharray="3 3"
                  horizontal={false}
                />
                <XAxis
                  type="number"
                  {...COMMON_AXIS_PROPS}
                  tickFormatter={(v: number) => `${v}분`}
                />
                <YAxis
                  type="category"
                  dataKey="channelName"
                  width={120}
                  {...COMMON_AXIS_PROPS}
                />
                <Tooltip
                  contentStyle={tooltipStyle()}
                  labelStyle={{ color: CHART_COLORS.text }}
                  itemStyle={{ color: CHART_COLORS.text }}
                  formatter={(value: number) => [formatPopularityDuration(value), '체류']}
                />
                <Bar
                  dataKey="durationMin"
                  fill={CHART_COLORS.primary}
                  radius={[0, 4, 4, 0]}
                >
                  <LabelList
                    dataKey="durationMin"
                    position="right"
                    fill={CHART_COLORS.text}
                    fontSize={11}
                    formatter={(value: number) => formatPopularityDuration(value)}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>
    </div>
  );
}
