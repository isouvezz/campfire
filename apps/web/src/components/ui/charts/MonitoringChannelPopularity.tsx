'use client';

import type { ActivityReportMemberDto, ActivityReportChannelPopularity, DwellType } from '@campfire/shared';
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
  /** 채널별 전수 인기도 (API channelPopularity). 멤버 topChannels(top3)와 별개. */
  channelPopularity: ActivityReportChannelPopularity[];
  /** 인기 채널 표시 상위 N (default 8). */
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

// DM은 클래스 무관 전역 dwell이라 클래스 활동 리포트에서 제외 (API 쿼리 단계에서도 제외됨).
const TYPE_ORDER: { type: Exclude<DwellType, 'DM'>; label: string }[] = [
  { type: 'CHAT_CHANNEL', label: '채팅 채널' },
  { type: 'VOICE_CHANNEL', label: '음성 채널' },
  { type: 'LOUNGE', label: '라운지' },
  { type: 'VIDEO_LECTURE', label: '화상 강의' },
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
  // activityMs after subtracting voice/lounge/video time. Negative results
  // (rounding skew, partial overlap) are clamped to 0.
  let chatSec = 0;
  let voiceSec = 0;
  let loungeSec = 0;
  let videoSec = 0;

  for (const m of members) {
    const mVoice = m.voiceDurationSec ?? 0;
    const mLounge = m.loungeDurationSec ?? 0;
    const mVideo = (m.videoMs ?? 0) / 1000;
    const mTotal = (m.activityMs ?? 0) / 1000;
    const mChat = Math.max(0, mTotal - mVoice - mLounge - mVideo);
    chatSec += mChat;
    voiceSec += mVoice;
    loungeSec += mLounge;
    videoSec += mVideo;
  }

  const secByType: Record<Exclude<DwellType, 'DM'>, number> = {
    CHAT_CHANNEL: chatSec,
    VOICE_CHANNEL: voiceSec,
    LOUNGE: loungeSec,
    VIDEO_LECTURE: videoSec,
  };

  return TYPE_ORDER.map(({ type, label }) => ({
    type,
    label,
    durationMin: Math.round(secByType[type] / SEC_PER_MIN),
    fill: CHART_COLORS[type],
  }));
}

/** 채널별 전수 인기도 → 분 단위 변환 → 상위 N. (멤버 topChannels 부분합이 아닌 전수 집계) */
export function buildChannelRows(
  channelPopularity: ActivityReportChannelPopularity[],
  limit: number,
): ChannelRow[] {
  return channelPopularity
    .map((ch) => ({
      channelId: ch.channelId,
      channelName: ch.channelName,
      durationMin: Math.round((ch.dwellMs ?? 0) / MS_PER_MIN),
    }))
    .filter((r) => r.durationMin > 0)
    .sort((a, b) => b.durationMin - a.durationMin)
    .slice(0, limit);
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
  channelPopularity,
  topChannelLimit = 8,
  className,
}: MonitoringChannelPopularityProps) {
  const typeRows = buildTypeRows(members);
  const channelRows = buildChannelRows(channelPopularity, topChannelLimit);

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
