// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, cleanup } from '@testing-library/react';
import type { TimelineMemberDto, TimelineSessionDto } from '@campfire/shared';
import {
  MonitoringMemberTimeline,
  computeSessionLayout,
  buildDayTicks,
  formatTimelineDuration,
} from './MonitoringMemberTimeline';
import { CHART_COLORS } from './recharts-theme';

afterEach(() => cleanup());

const TIMELINE_WIDTH = 720; // mirrors component constant

describe('formatTimelineDuration', () => {
  it('0 → "0초"', () => expect(formatTimelineDuration(0)).toBe('0초'));
  it('45000ms → "45초"', () => expect(formatTimelineDuration(45_000)).toBe('45초'));
  it('5 minutes → "5분"', () => expect(formatTimelineDuration(5 * 60_000)).toBe('5분'));
  it('1 hour → "1시간"', () => expect(formatTimelineDuration(60 * 60_000)).toBe('1시간'));
  it('90 minutes → "1시간 30분"', () =>
    expect(formatTimelineDuration(90 * 60_000)).toBe('1시간 30분'));
});

describe('buildDayTicks', () => {
  it('produces ticks for a 5-day range', () => {
    // 2026-05-10T00:00 KST ~ 2026-05-15T00:00 KST
    const start = '2026-05-09T15:00:00.000Z';
    const end = '2026-05-14T15:00:00.000Z';
    const ticks = buildDayTicks(start, end);
    expect(ticks.length).toBeGreaterThan(0);
    expect(ticks[0]?.label).toMatch(/^\d{2}-\d{2}$/);
  });
  it('empty when end <= start', () => {
    expect(buildDayTicks('2026-05-10T00:00:00Z', '2026-05-10T00:00:00Z')).toEqual([]);
  });
});

describe('computeSessionLayout', () => {
  it('session in middle of 5-day range maps to correct x/width ratios', () => {
    // 5-day range. Session = day 2 → 4 (2 days long, starting at 40%, width 40%)
    const rangeStart = '2026-05-10T00:00:00.000Z';
    const rangeEnd = '2026-05-15T00:00:00.000Z'; // 5 days
    const sessionStart = new Date('2026-05-12T00:00:00.000Z').getTime(); // day 2 (40%)
    const sessionEnd = new Date('2026-05-14T00:00:00.000Z').getTime(); // day 4 (80%)
    const sessions: TimelineSessionDto[] = [
      {
        userId: 'u1',
        type: 'CHAT_CHANNEL',
        targetId: 'c1',
        startedAt: new Date(sessionStart).toISOString(),
        endedAt: new Date(sessionEnd).toISOString(),
      },
    ];
    const members: TimelineMemberDto[] = [{ userId: 'u1', name: 'Alice' }];
    const layout = computeSessionLayout({
      members,
      sessions,
      rangeStart,
      rangeEnd,
      width: TIMELINE_WIDTH,
      nowMs: Date.now(),
    });
    expect(layout.length).toBe(1);
    expect(layout[0]?.x).toBeCloseTo(0.4 * TIMELINE_WIDTH, 2);
    expect(layout[0]?.width).toBeCloseTo(0.4 * TIMELINE_WIDTH, 2);
    expect(layout[0]?.rowIndex).toBe(0);
  });

  it('session with endedAt=null uses nowMs', () => {
    const rangeStart = '2026-05-10T00:00:00.000Z';
    const rangeEnd = '2026-05-15T00:00:00.000Z';
    const nowMs = new Date('2026-05-13T00:00:00.000Z').getTime(); // 60% point
    const sessions: TimelineSessionDto[] = [
      {
        userId: 'u1',
        type: 'VOICE_CHANNEL',
        targetId: null,
        startedAt: '2026-05-12T00:00:00.000Z', // 40%
        endedAt: null,
      },
    ];
    const members: TimelineMemberDto[] = [{ userId: 'u1', name: 'A' }];
    const layout = computeSessionLayout({
      members,
      sessions,
      rangeStart,
      rangeEnd,
      width: TIMELINE_WIDTH,
      nowMs,
    });
    expect(layout.length).toBe(1);
    expect(layout[0]?.x).toBeCloseTo(0.4 * TIMELINE_WIDTH, 2);
    expect(layout[0]?.width).toBeCloseTo(0.2 * TIMELINE_WIDTH, 2);
  });

  it('very short session gets minimum 2px width', () => {
    const rangeStart = '2026-05-10T00:00:00.000Z';
    const rangeEnd = '2026-05-15T00:00:00.000Z';
    const sessions: TimelineSessionDto[] = [
      {
        userId: 'u1',
        type: 'DM',
        targetId: null,
        startedAt: '2026-05-12T00:00:00.000Z',
        endedAt: '2026-05-12T00:00:01.000Z', // 1 second
      },
    ];
    const members: TimelineMemberDto[] = [{ userId: 'u1', name: 'A' }];
    const layout = computeSessionLayout({
      members,
      sessions,
      rangeStart,
      rangeEnd,
      width: TIMELINE_WIDTH,
      nowMs: Date.now(),
    });
    expect(layout[0]?.width).toBeGreaterThanOrEqual(2);
  });

  it('skips sessions whose user is not in members', () => {
    const sessions: TimelineSessionDto[] = [
      {
        userId: 'unknown',
        type: 'LOUNGE',
        targetId: null,
        startedAt: '2026-05-12T00:00:00.000Z',
        endedAt: '2026-05-13T00:00:00.000Z',
      },
    ];
    const members: TimelineMemberDto[] = [{ userId: 'u1', name: 'A' }];
    const layout = computeSessionLayout({
      members,
      sessions,
      rangeStart: '2026-05-10T00:00:00.000Z',
      rangeEnd: '2026-05-15T00:00:00.000Z',
      width: TIMELINE_WIDTH,
      nowMs: Date.now(),
    });
    expect(layout.length).toBe(0);
  });

  it('assigns rowIndex from members array order', () => {
    const sessions: TimelineSessionDto[] = [
      {
        userId: 'b',
        type: 'CHAT_CHANNEL',
        targetId: null,
        startedAt: '2026-05-12T00:00:00.000Z',
        endedAt: '2026-05-13T00:00:00.000Z',
      },
    ];
    const members: TimelineMemberDto[] = [
      { userId: 'a', name: 'A' },
      { userId: 'b', name: 'B' },
      { userId: 'c', name: 'C' },
    ];
    const layout = computeSessionLayout({
      members,
      sessions,
      rangeStart: '2026-05-10T00:00:00.000Z',
      rangeEnd: '2026-05-15T00:00:00.000Z',
      width: TIMELINE_WIDTH,
      nowMs: Date.now(),
    });
    expect(layout[0]?.rowIndex).toBe(1);
  });
});

describe('MonitoringMemberTimeline', () => {
  it('renders 1 row per member', () => {
    const members: TimelineMemberDto[] = [
      { userId: 'a', name: 'Alice' },
      { userId: 'b', name: 'Bob' },
      { userId: 'c', name: 'Cary' },
    ];
    const sessions: TimelineSessionDto[] = [
      {
        userId: 'a',
        type: 'CHAT_CHANNEL',
        targetId: null,
        startedAt: '2026-05-12T00:00:00.000Z',
        endedAt: '2026-05-13T00:00:00.000Z',
      },
    ];
    const { container } = render(
      <MonitoringMemberTimeline
        members={members}
        sessions={sessions}
        rangeStart="2026-05-10T00:00:00.000Z"
        rangeEnd="2026-05-15T00:00:00.000Z"
      />,
    );
    const rows = container.querySelectorAll('[data-testid^="timeline-row-"]');
    expect(rows.length).toBe(3);
  });

  it('session rect uses CHART_COLORS[type] fill', () => {
    const members: TimelineMemberDto[] = [{ userId: 'u1', name: 'U' }];
    const sessions: TimelineSessionDto[] = [
      {
        userId: 'u1',
        type: 'VOICE_CHANNEL',
        targetId: null,
        startedAt: '2026-05-12T00:00:00.000Z',
        endedAt: '2026-05-13T00:00:00.000Z',
      },
      {
        userId: 'u1',
        type: 'LOUNGE',
        targetId: null,
        startedAt: '2026-05-13T00:00:00.000Z',
        endedAt: '2026-05-14T00:00:00.000Z',
      },
    ];
    const { container } = render(
      <MonitoringMemberTimeline
        members={members}
        sessions={sessions}
        rangeStart="2026-05-10T00:00:00.000Z"
        rangeEnd="2026-05-15T00:00:00.000Z"
      />,
    );
    const voiceRect = container.querySelector(
      '[data-testid="timeline-session-u1-0"]',
    );
    const loungeRect = container.querySelector(
      '[data-testid="timeline-session-u1-1"]',
    );
    expect(voiceRect?.getAttribute('fill')).toBe(CHART_COLORS.VOICE_CHANNEL);
    expect(loungeRect?.getAttribute('fill')).toBe(CHART_COLORS.LOUNGE);
  });

  it('renders <title> with type + range + duration', () => {
    const members: TimelineMemberDto[] = [{ userId: 'u1', name: 'U' }];
    const sessions: TimelineSessionDto[] = [
      {
        userId: 'u1',
        type: 'VIDEO_LECTURE',
        targetId: 'room1',
        startedAt: '2026-05-12T00:00:00.000Z',
        endedAt: '2026-05-12T01:30:00.000Z', // 1.5h
      },
    ];
    const { container } = render(
      <MonitoringMemberTimeline
        members={members}
        sessions={sessions}
        rangeStart="2026-05-10T00:00:00.000Z"
        rangeEnd="2026-05-15T00:00:00.000Z"
      />,
    );
    const rect = container.querySelector('[data-testid="timeline-session-u1-0"]');
    const title = rect?.querySelector('title');
    expect(title?.textContent).toContain('강의');
    expect(title?.textContent).toContain('1시간 30분');
  });

  it('open session (endedAt=null) — title says "진행중"', () => {
    const members: TimelineMemberDto[] = [{ userId: 'u1', name: 'U' }];
    const sessions: TimelineSessionDto[] = [
      {
        userId: 'u1',
        type: 'CHAT_CHANNEL',
        targetId: null,
        startedAt: '2026-05-12T00:00:00.000Z',
        endedAt: null,
      },
    ];
    const nowMs = new Date('2026-05-13T00:00:00.000Z').getTime();
    const { container } = render(
      <MonitoringMemberTimeline
        members={members}
        sessions={sessions}
        rangeStart="2026-05-10T00:00:00.000Z"
        rangeEnd="2026-05-15T00:00:00.000Z"
        nowMs={nowMs}
      />,
    );
    const rect = container.querySelector('[data-testid="timeline-session-u1-0"]');
    const title = rect?.querySelector('title');
    expect(title?.textContent).toContain('진행중');
  });

  it('empty sessions → EmptyChart', () => {
    const { getByText } = render(
      <MonitoringMemberTimeline
        members={[{ userId: 'u1', name: 'U' }]}
        sessions={[]}
        rangeStart="2026-05-10T00:00:00.000Z"
        rangeEnd="2026-05-15T00:00:00.000Z"
      />,
    );
    expect(getByText('해당 기간 활동 세션 없음')).toBeTruthy();
  });

  it('empty members → EmptyChart', () => {
    const { getByText } = render(
      <MonitoringMemberTimeline
        members={[]}
        sessions={[
          {
            userId: 'u1',
            type: 'CHAT_CHANNEL',
            targetId: null,
            startedAt: '2026-05-12T00:00:00.000Z',
            endedAt: null,
          },
        ]}
        rangeStart="2026-05-10T00:00:00.000Z"
        rangeEnd="2026-05-15T00:00:00.000Z"
      />,
    );
    expect(getByText('해당 기간 활동 세션 없음')).toBeTruthy();
  });

  it('exceeding maxVisibleRows enables vertical scroll', () => {
    const members: TimelineMemberDto[] = Array.from({ length: 15 }, (_, i) => ({
      userId: `u${i}`,
      name: `M${i}`,
    }));
    const sessions: TimelineSessionDto[] = [
      {
        userId: 'u0',
        type: 'CHAT_CHANNEL',
        targetId: null,
        startedAt: '2026-05-12T00:00:00.000Z',
        endedAt: '2026-05-13T00:00:00.000Z',
      },
    ];
    const { container } = render(
      <MonitoringMemberTimeline
        members={members}
        sessions={sessions}
        rangeStart="2026-05-10T00:00:00.000Z"
        rangeEnd="2026-05-15T00:00:00.000Z"
        maxVisibleRows={10}
      />,
    );
    const wrap = container.querySelector(
      '[data-testid="monitoring-member-timeline"]',
    ) as HTMLElement | null;
    expect(wrap).toBeTruthy();
    expect(wrap?.style.overflowY).toBe('auto');
  });

  it("'use client' directive present", () => {
    const path = resolve(__dirname, 'MonitoringMemberTimeline.tsx');
    const source = readFileSync(path, 'utf8');
    expect(source.startsWith("'use client'")).toBe(true);
  });
});
