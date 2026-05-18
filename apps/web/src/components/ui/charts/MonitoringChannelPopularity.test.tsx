// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, cleanup } from '@testing-library/react';
import type { ActivityReportMemberDto } from '@campfire/shared';
import {
  MonitoringChannelPopularity,
  buildTypeRows,
  buildChannelRows,
  formatPopularityDuration,
} from './MonitoringChannelPopularity';
import { CHART_COLORS } from './recharts-theme';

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

function withSize(node: React.ReactNode) {
  return <div style={{ width: 600, height: 400 }}>{node}</div>;
}

const SEC = 1;
const MIN_SEC = 60;

function makeMember(
  partial: Partial<ActivityReportMemberDto> & { userId: string },
): ActivityReportMemberDto {
  return {
    userId: partial.userId,
    name: partial.name ?? `User ${partial.userId}`,
    avatarUrl: null,
    role: 'STUDENT',
    activityMs: partial.activityMs ?? 0,
    messageCount: partial.messageCount ?? 0,
    videoMs: partial.videoMs ?? 0,
    topChannels: partial.topChannels ?? [],
    attendedDays: partial.attendedDays ?? 0,
    loungeDurationSec: partial.loungeDurationSec ?? 0,
    voiceDurationSec: partial.voiceDurationSec ?? 0,
    dmDurationSec: partial.dmDurationSec ?? 0,
  };
}

describe('formatPopularityDuration', () => {
  it('0 → "0분"', () => expect(formatPopularityDuration(0)).toBe('0분'));
  it('45 → "45분"', () => expect(formatPopularityDuration(45)).toBe('45분'));
  it('60 → "1시간"', () => expect(formatPopularityDuration(60)).toBe('1시간'));
  it('90 → "1시간 30분"', () => expect(formatPopularityDuration(90)).toBe('1시간 30분'));
});

describe('buildTypeRows', () => {
  it('returns 5 rows in CHAT/VOICE/LOUNGE/VIDEO/DM order with CHART_COLORS', () => {
    const rows = buildTypeRows([]);
    expect(rows.map((r) => r.type)).toEqual([
      'CHAT_CHANNEL',
      'VOICE_CHANNEL',
      'LOUNGE',
      'VIDEO_LECTURE',
      'DM',
    ]);
    expect(rows[0]?.fill).toBe(CHART_COLORS.CHAT_CHANNEL);
    expect(rows[1]?.fill).toBe(CHART_COLORS.VOICE_CHANNEL);
    expect(rows[2]?.fill).toBe(CHART_COLORS.LOUNGE);
    expect(rows[3]?.fill).toBe(CHART_COLORS.VIDEO_LECTURE);
    expect(rows[4]?.fill).toBe(CHART_COLORS.DM);
  });

  it('sums per-type seconds across multiple members and converts to minutes', () => {
    // member A: total 10min, voice 2min, lounge 1min, dm 0, video 0 → chat 7min
    // member B: total 6min, voice 0, lounge 0, dm 3min, video 1min → chat 2min
    const members = [
      makeMember({
        userId: 'a',
        activityMs: 10 * MIN_SEC * 1000,
        voiceDurationSec: 2 * MIN_SEC,
        loungeDurationSec: 1 * MIN_SEC,
        dmDurationSec: 0,
        videoMs: 0,
      }),
      makeMember({
        userId: 'b',
        activityMs: 6 * MIN_SEC * 1000,
        voiceDurationSec: 0,
        loungeDurationSec: 0,
        dmDurationSec: 3 * MIN_SEC,
        videoMs: 1 * MIN_SEC * 1000,
      }),
    ];
    const rows = buildTypeRows(members);
    // CHAT total = 7 + 2 = 9min
    expect(rows.find((r) => r.type === 'CHAT_CHANNEL')?.durationMin).toBe(9);
    // VOICE = 2 + 0 = 2
    expect(rows.find((r) => r.type === 'VOICE_CHANNEL')?.durationMin).toBe(2);
    // LOUNGE = 1 + 0 = 1
    expect(rows.find((r) => r.type === 'LOUNGE')?.durationMin).toBe(1);
    // VIDEO_LECTURE = 0 + 1 = 1
    expect(rows.find((r) => r.type === 'VIDEO_LECTURE')?.durationMin).toBe(1);
    // DM = 0 + 3 = 3
    expect(rows.find((r) => r.type === 'DM')?.durationMin).toBe(3);
  });

  it('clamps CHAT_CHANNEL to 0 when activityMs < sum of others', () => {
    const members = [
      makeMember({
        userId: 'x',
        activityMs: 1 * MIN_SEC * 1000,
        voiceDurationSec: 10 * MIN_SEC,
      }),
    ];
    const rows = buildTypeRows(members);
    expect(rows.find((r) => r.type === 'CHAT_CHANNEL')?.durationMin).toBe(0);
    expect(rows.find((r) => r.type === 'VOICE_CHANNEL')?.durationMin).toBe(10);
  });
});

describe('buildChannelRows', () => {
  it('aggregates topChannels across members and sorts desc, takes top N', () => {
    const members = [
      makeMember({
        userId: 'a',
        topChannels: [
          { channelId: 'c1', channelName: 'general', dwellMs: 5 * MIN_SEC * 1000 },
          { channelId: 'c2', channelName: 'random', dwellMs: 2 * MIN_SEC * 1000 },
        ],
      }),
      makeMember({
        userId: 'b',
        topChannels: [
          { channelId: 'c1', channelName: 'general', dwellMs: 3 * MIN_SEC * 1000 },
          { channelId: 'c3', channelName: 'qna', dwellMs: 4 * MIN_SEC * 1000 },
        ],
      }),
    ];
    const rows = buildChannelRows(members, 5);
    // c1 = 8min, c3 = 4min, c2 = 2min
    expect(rows.map((r) => r.channelId)).toEqual(['c1', 'c3', 'c2']);
    expect(rows[0]?.durationMin).toBe(8);
    expect(rows[1]?.durationMin).toBe(4);
    expect(rows[2]?.durationMin).toBe(2);
  });

  it('limit caps result size', () => {
    const members = [
      makeMember({
        userId: 'a',
        topChannels: Array.from({ length: 10 }, (_, i) => ({
          channelId: `c${i}`,
          channelName: `ch${i}`,
          dwellMs: (10 - i) * SEC * 1000,
        })),
      }),
    ];
    const rows = buildChannelRows(members, 3);
    expect(rows.length).toBe(3);
    expect(rows[0]?.channelId).toBe('c0');
    expect(rows[2]?.channelId).toBe('c2');
  });

  it('returns [] when no topChannels', () => {
    expect(buildChannelRows([], 5)).toEqual([]);
    expect(buildChannelRows([makeMember({ userId: 'a' })], 5)).toEqual([]);
  });
});

describe('MonitoringChannelPopularity', () => {
  it('renders 5 type bar groups (one per DwellType)', () => {
    const members = [
      makeMember({
        userId: 'a',
        activityMs: 10 * MIN_SEC * 1000,
        voiceDurationSec: 2 * MIN_SEC,
      }),
    ];
    const { container } = render(withSize(<MonitoringChannelPopularity members={members} />));
    // recharts wraps each bar data point in a `<g class="recharts-layer recharts-bar-rectangle">`
    // Type section only (no channels section since topChannels empty) → exactly 5 bar groups
    const barGroups = container.querySelectorAll('g.recharts-bar-rectangle');
    expect(barGroups.length).toBe(5);
  });

  it('renders both sections when channels exist', () => {
    const members = [
      makeMember({
        userId: 'a',
        activityMs: 5 * MIN_SEC * 1000,
        topChannels: [
          { channelId: 'c1', channelName: 'general', dwellMs: 5 * MIN_SEC * 1000 },
        ],
      }),
    ];
    const { container } = render(withSize(<MonitoringChannelPopularity members={members} />));
    expect(container.querySelector('[data-testid="popularity-type-section"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="popularity-channel-section"]')).toBeTruthy();
  });

  it('all-zero + no channels → EmptyChart', () => {
    const { getByText } = render(<MonitoringChannelPopularity members={[]} />);
    expect(getByText('해당 기간 채널 활동 없음')).toBeTruthy();
  });

  it('all-zero with all-zero member → EmptyChart', () => {
    const members = [makeMember({ userId: 'a' })]; // all zero
    const { getByText } = render(<MonitoringChannelPopularity members={members} />);
    expect(getByText('해당 기간 채널 활동 없음')).toBeTruthy();
  });

  it('shows per-section EmptyChart for channels when only type data exists', () => {
    const members = [
      makeMember({
        userId: 'a',
        activityMs: 5 * MIN_SEC * 1000,
        voiceDurationSec: 5 * MIN_SEC,
      }),
    ];
    const { getByText } = render(withSize(<MonitoringChannelPopularity members={members} />));
    expect(getByText('채널 활동 없음')).toBeTruthy();
  });

  it("'use client' directive present", () => {
    const path = resolve(__dirname, 'MonitoringChannelPopularity.tsx');
    const source = readFileSync(path, 'utf8');
    expect(source.startsWith("'use client'")).toBe(true);
  });
});
