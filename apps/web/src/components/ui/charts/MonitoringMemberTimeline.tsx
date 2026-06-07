'use client';

import { useTheme } from 'next-themes';
import type { TimelineMemberDto, TimelineSessionDto, DwellType } from '@campfire/shared';
import { getChartTheme } from './recharts-theme';
import { EmptyChart } from './EmptyChart';

export interface MonitoringMemberTimelineProps {
  members: TimelineMemberDto[];
  sessions: TimelineSessionDto[];
  rangeStart: string;
  rangeEnd: string;
  /** Override Date.now() for deterministic tests / SSR. */
  nowMs?: number;
  /** Max visible rows before vertical scroll kicks in (default 10). */
  maxVisibleRows?: number;
  className?: string;
}

const LABEL_WIDTH = 80;
const CHART_PADDING_X = 12;
const TIMELINE_WIDTH = 720; // logical SVG width for the timeline area
const ROW_HEIGHT = 26;
const ROW_GAP = 4;
const SESSION_BAR_HEIGHT = 18;
const TIME_AXIS_HEIGHT = 22;
const MIN_BAR_WIDTH = 2;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

const TYPE_LABEL: Record<DwellType, string> = {
  CHAT_CHANNEL: '채팅',
  VOICE_CHANNEL: '화상',
  LOUNGE: '라운지',
  VIDEO_LECTURE: '강의',
  DM: 'DM',
};

interface ComputedSession {
  member: TimelineMemberDto;
  session: TimelineSessionDto;
  rowIndex: number;
  x: number;
  width: number;
  durationLabel: string;
  rangeLabel: string;
}

/** ISO timestamp → KST display string (MM-DD HH:mm). */
function formatKstShort(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const kst = new Date(d.getTime() + KST_OFFSET_MS);
  const mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(kst.getUTCDate()).padStart(2, '0');
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const mi = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

/** ms duration → "Nh Mm" or "Mm" or "Ns" (short Korean). */
export function formatTimelineDuration(ms: number): string {
  if (ms <= 0) return '0초';
  const totalSec = Math.floor(ms / 1000);
  if (totalSec < 60) return `${totalSec}초`;
  const totalMin = Math.floor(totalSec / 60);
  if (totalMin < 60) return `${totalMin}분`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (m === 0) return `${h}시간`;
  return `${h}시간 ${m}분`;
}

/** Generate day-axis tick info (KST date labels). At most ~10 ticks. */
export function buildDayTicks(
  rangeStart: string,
  rangeEnd: string,
): { labelMs: number; label: string }[] {
  const startMs = new Date(rangeStart).getTime();
  const endMs = new Date(rangeEnd).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return [];
  }
  // Floor start to KST midnight
  const kstStart = startMs + KST_OFFSET_MS;
  const kstMidnightStart = Math.floor(kstStart / ONE_DAY_MS) * ONE_DAY_MS;
  const firstTickUtcMs = kstMidnightStart - KST_OFFSET_MS;
  const totalDays = Math.ceil((endMs - firstTickUtcMs) / ONE_DAY_MS);
  // Stride: at most ~10 ticks
  const stride = Math.max(1, Math.ceil(totalDays / 10));
  const ticks: { labelMs: number; label: string }[] = [];
  for (let i = 0; i <= totalDays; i += stride) {
    const ts = firstTickUtcMs + i * ONE_DAY_MS;
    if (ts < startMs - ONE_DAY_MS) continue;
    if (ts > endMs) break;
    const kst = new Date(ts + KST_OFFSET_MS);
    const mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(kst.getUTCDate()).padStart(2, '0');
    ticks.push({ labelMs: ts, label: `${mm}-${dd}` });
  }
  return ticks;
}

/**
 * Pure helper: compute pixel coords for every session.
 * Exported for unit tests so we can assert x/width math directly.
 */
export function computeSessionLayout(params: {
  members: TimelineMemberDto[];
  sessions: TimelineSessionDto[];
  rangeStart: string;
  rangeEnd: string;
  width: number;
  nowMs: number;
}): ComputedSession[] {
  const { members, sessions, rangeStart, rangeEnd, width, nowMs } = params;
  const startMs = new Date(rangeStart).getTime();
  const endMs = new Date(rangeEnd).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return [];
  }
  const totalMs = endMs - startMs;
  const memberIndex = new Map<string, { member: TimelineMemberDto; index: number }>();
  members.forEach((m, i) => memberIndex.set(m.userId, { member: m, index: i }));

  const out: ComputedSession[] = [];
  for (const s of sessions) {
    const idx = memberIndex.get(s.userId);
    if (!idx) continue;
    const sStart = new Date(s.startedAt).getTime();
    const sEnd = s.endedAt ? new Date(s.endedAt).getTime() : nowMs;
    if (!Number.isFinite(sStart) || !Number.isFinite(sEnd)) continue;

    // Clip to range
    const clippedStart = Math.max(startMs, sStart);
    const clippedEnd = Math.min(endMs, sEnd);
    if (clippedEnd <= clippedStart) continue;

    const xRatio = (clippedStart - startMs) / totalMs;
    const wRatio = (clippedEnd - clippedStart) / totalMs;
    const x = xRatio * width;
    const w = Math.max(MIN_BAR_WIDTH, wRatio * width);

    out.push({
      member: idx.member,
      session: s,
      rowIndex: idx.index,
      x,
      width: w,
      durationLabel: formatTimelineDuration(sEnd - sStart),
      rangeLabel: `${formatKstShort(s.startedAt)}~${
        s.endedAt ? formatKstShort(s.endedAt) : '진행중'
      }`,
    });
  }
  return out;
}

export function MonitoringMemberTimeline({
  members,
  sessions,
  rangeStart,
  rangeEnd,
  nowMs,
  maxVisibleRows = 10,
  className,
}: MonitoringMemberTimelineProps) {
  const { resolvedTheme } = useTheme();
  const { CHART_COLORS } = getChartTheme(resolvedTheme === 'dark');
  if (!sessions || sessions.length === 0) {
    return <EmptyChart message="해당 기간 활동 세션 없음" />;
  }
  if (!members || members.length === 0) {
    return <EmptyChart message="해당 기간 활동 세션 없음" />;
  }

  const now = nowMs ?? Date.now();
  const computed = computeSessionLayout({
    members,
    sessions,
    rangeStart,
    rangeEnd,
    width: TIMELINE_WIDTH,
    nowMs: now,
  });

  const ticks = buildDayTicks(rangeStart, rangeEnd);
  const startMs = new Date(rangeStart).getTime();
  const endMs = new Date(rangeEnd).getTime();
  const totalMs = endMs - startMs;
  const totalRows = members.length;
  const innerHeight = totalRows * (ROW_HEIGHT + ROW_GAP);
  const svgHeight = innerHeight + TIME_AXIS_HEIGHT;
  const totalWidth = LABEL_WIDTH + TIMELINE_WIDTH + CHART_PADDING_X * 2;

  // Vertical scroll cap — limit container height to maxVisibleRows
  const visibleRowsHeight =
    Math.min(totalRows, maxVisibleRows) * (ROW_HEIGHT + ROW_GAP) + TIME_AXIS_HEIGHT + 4;
  const isScrollable = totalRows > maxVisibleRows;

  return (
    <div
      className={className}
      data-testid="monitoring-member-timeline"
      style={{
        width: '100%',
        maxHeight: isScrollable ? visibleRowsHeight : undefined,
        overflowY: isScrollable ? 'auto' : 'visible',
        overflowX: 'hidden',
      }}
    >
      <svg
        width="100%"
        height={svgHeight}
        viewBox={`0 0 ${totalWidth} ${svgHeight}`}
        preserveAspectRatio="xMinYMin meet"
        role="img"
        aria-label="멤버별 활동 세션 타임라인"
      >
        {/* Day axis (top) */}
        {ticks.map((t) => {
          const ratio = (t.labelMs - startMs) / totalMs;
          const x = LABEL_WIDTH + CHART_PADDING_X + ratio * TIMELINE_WIDTH;
          return (
            <g key={`tick-${t.labelMs}`}>
              <line
                x1={x}
                x2={x}
                y1={TIME_AXIS_HEIGHT - 4}
                y2={svgHeight}
                stroke={CHART_COLORS.grid}
                strokeDasharray="2 4"
              />
              <text
                x={x}
                y={TIME_AXIS_HEIGHT - 8}
                fill={CHART_COLORS.axis}
                fontSize={10}
                textAnchor="middle"
              >
                {t.label}
              </text>
            </g>
          );
        })}

        {/* Member rows: label + background lane */}
        {members.map((m, i) => {
          const rowY = TIME_AXIS_HEIGHT + i * (ROW_HEIGHT + ROW_GAP);
          const barY = rowY + (ROW_HEIGHT - SESSION_BAR_HEIGHT) / 2;
          return (
            <g key={`row-${m.userId}`} data-testid={`timeline-row-${m.userId}`}>
              <text
                x={LABEL_WIDTH - 6}
                y={rowY + ROW_HEIGHT / 2 + 4}
                fill={CHART_COLORS.text}
                fontSize={11}
                textAnchor="end"
              >
                {m.name}
              </text>
              <rect
                x={LABEL_WIDTH + CHART_PADDING_X}
                y={barY}
                width={TIMELINE_WIDTH}
                height={SESSION_BAR_HEIGHT}
                fill={CHART_COLORS.grid}
                opacity={0.2}
                rx={2}
                ry={2}
              />
            </g>
          );
        })}

        {/* Session bars */}
        {computed.map((c, i) => {
          const rowY = TIME_AXIS_HEIGHT + c.rowIndex * (ROW_HEIGHT + ROW_GAP);
          const barY = rowY + (ROW_HEIGHT - SESSION_BAR_HEIGHT) / 2;
          const x = LABEL_WIDTH + CHART_PADDING_X + c.x;
          const typeLabel = TYPE_LABEL[c.session.type] ?? c.session.type;
          return (
            <rect
              key={`s-${i}-${c.session.userId}-${c.session.startedAt}`}
              data-testid={`timeline-session-${c.session.userId}-${i}`}
              data-type={c.session.type}
              data-x={c.x}
              data-width={c.width}
              x={x}
              y={barY}
              width={c.width}
              height={SESSION_BAR_HEIGHT}
              fill={CHART_COLORS[c.session.type]}
              rx={2}
              ry={2}
            >
              <title>{`${typeLabel} ${c.rangeLabel} — ${c.durationLabel}`}</title>
            </rect>
          );
        })}
      </svg>
    </div>
  );
}
