'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { Breadcrumb } from '@/components/Breadcrumb';
import { RefreshCw, Users, Layers, Radio, AlertCircle } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { MonitoringSummaryDto } from '@campfire/shared';

const POLL_INTERVAL_MS = 30_000;

const CHART_COLORS = {
  primary: '#f97316',
  axis: '#a1a1aa',
  grid: '#3f3f46',
  tooltipBg: '#27272a',
  tooltipBorder: '#52525b',
  text: '#fafafa',
} as const;

const AXIS_PROPS = {
  stroke: CHART_COLORS.axis,
  tick: { fill: CHART_COLORS.axis, fontSize: 11 },
  axisLine: { stroke: CHART_COLORS.grid },
} as const;

function tooltipStyle() {
  return {
    backgroundColor: CHART_COLORS.tooltipBg,
    border: `1px solid ${CHART_COLORS.tooltipBorder}`,
    color: CHART_COLORS.text,
    fontSize: 12,
  } as const;
}

interface ChartRow {
  classId: string;
  className: string;
  activeUserCount: number;
}

function buildChartRows(classes: MonitoringSummaryDto['classes']): ChartRow[] {
  return [...classes]
    .sort((a, b) => b.activeUserCount - a.activeUserCount)
    .map((c) => ({
      classId: c.classId,
      className: c.className,
      activeUserCount: c.activeUserCount,
    }));
}

export default function ActivityMonitoringPage() {
  const [data, setData] = useState<MonitoringSummaryDto | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const mounted = useRef(true);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setIsRefreshing(true);
    try {
      const res = await fetch('/api/v1/admin/monitoring', { cache: 'no-store' });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as
          | { error?: { message?: string } }
          | null;
        throw new Error(body?.error?.message ?? `HTTP ${res.status}`);
      }
      const json = (await res.json()) as { data: MonitoringSummaryDto };
      if (!mounted.current) return;
      setData(json.data);
      setError(null);
    } catch (e) {
      if (!mounted.current) return;
      setError(e instanceof Error ? e.message : 'unknown error');
    } finally {
      if (mounted.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void load({ silent: true });
    const id = setInterval(() => {
      void load({ silent: true });
    }, POLL_INTERVAL_MS);
    return () => {
      mounted.current = false;
      clearInterval(id);
    };
  }, [load]);

  const chartRows = data ? buildChartRows(data.classes) : [];
  const chartHeight = Math.max(220, 28 * chartRows.length + 40);

  return (
    <div className="flex min-h-screen bg-zinc-950 text-white">
      <AdminSidebar active="activity" />
      <main className="flex-1">
        <div className="border-b border-zinc-800 bg-[#2c2e35] px-6 py-4">
          <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '활동 모니터링' }]} />
          <div className="mt-2 flex items-center gap-3">
            <h1 className="text-lg font-bold">활동 모니터링</h1>
            <span className="text-xs text-zinc-500">
              {data?.capturedAt
                ? `최근 갱신 ${new Date(data.capturedAt).toLocaleTimeString('ko-KR')}`
                : '—'}
            </span>
            <button
              onClick={() => void load()}
              className="ml-auto rounded-lg p-1.5 text-zinc-500 transition-colors hover:text-zinc-300"
              title="새로고침"
              disabled={isRefreshing}
            >
              <RefreshCw size={16} className={isRefreshing ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        <div className="mx-auto max-w-6xl space-y-6 p-6">
          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-300"
            >
              <AlertCircle size={16} />
              <span>모니터링 데이터를 불러오지 못했습니다 — {error}</span>
              <button
                onClick={() => void load()}
                className="ml-auto rounded bg-red-500/20 px-3 py-1 text-xs text-red-200 hover:bg-red-500/30"
              >
                재시도
              </button>
            </div>
          )}

          <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <BigNumberCard
              label="활성 사용자 (heartbeat 90초)"
              value={data?.totalActiveUsers ?? null}
              loading={isLoading}
              icon={<Users size={18} />}
              accent="text-orange-400"
            />
            <BigNumberCard
              label="전체 클래스"
              value={data ? data.classes.length : null}
              loading={isLoading}
              icon={<Layers size={18} />}
              accent="text-sky-400"
            />
          </section>

          <section className="rounded-lg border border-zinc-800 bg-[#2c2e35] p-4">
            <h2 className="mb-3 text-sm font-semibold text-zinc-200">클래스별 활성 사용자</h2>
            {isLoading && !data ? (
              <div className="flex h-40 items-center justify-center text-sm text-zinc-500">
                로딩 중…
              </div>
            ) : chartRows.length === 0 ? (
              <div className="flex h-40 items-center justify-center text-sm text-zinc-500">
                활성 클래스가 없습니다
              </div>
            ) : (
              <div style={{ width: '100%', height: chartHeight }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    layout="vertical"
                    data={chartRows}
                    margin={{ top: 8, right: 56, bottom: 8, left: 16 }}
                  >
                    <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" {...AXIS_PROPS} allowDecimals={false} />
                    <YAxis type="category" dataKey="className" width={140} {...AXIS_PROPS} />
                    <Tooltip
                      contentStyle={tooltipStyle()}
                      labelStyle={{ color: CHART_COLORS.text }}
                      itemStyle={{ color: CHART_COLORS.text }}
                      formatter={(value: number) => [`${value}명`, '활성']}
                    />
                    <Bar dataKey="activeUserCount" radius={[0, 4, 4, 0]}>
                      {chartRows.map((row) => (
                        <Cell key={row.classId} fill={CHART_COLORS.primary} />
                      ))}
                      <LabelList
                        dataKey="activeUserCount"
                        position="right"
                        fill={CHART_COLORS.text}
                        fontSize={11}
                        formatter={(value: number) => `${value}명`}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-zinc-800 bg-[#2c2e35] p-4">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-200">
              <Radio size={14} className="text-emerald-400" />
              LiveKit 활성 룸
              <span className="text-xs font-normal text-zinc-500">
                ({data?.liveRooms.length ?? 0})
              </span>
            </h2>
            <div className="overflow-hidden rounded-lg border border-zinc-800">
              <table className="w-full text-sm">
                <thead className="bg-[#27272a] text-left text-zinc-500">
                  <tr>
                    <th className="px-4 py-2">룸명</th>
                    <th className="px-4 py-2">종류</th>
                    <th className="px-4 py-2">클래스 ID</th>
                    <th className="px-4 py-2 text-right">참가자</th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading && !data ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-sm text-zinc-500">
                        로딩 중…
                      </td>
                    </tr>
                  ) : !data || data.liveRooms.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-sm text-zinc-500">
                        현재 활성 룸이 없습니다
                      </td>
                    </tr>
                  ) : (
                    data.liveRooms.map((room) => (
                      <tr
                        key={room.name}
                        className="border-t border-zinc-800 transition-colors hover:bg-zinc-800/30"
                      >
                        <td className="px-4 py-2 font-mono text-xs text-white">{room.name}</td>
                        <td className="px-4 py-2">
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              room.kind === 'video'
                                ? 'bg-amber-500/20 text-amber-300'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {room.kind === 'video' ? '화상' : '라운지'}
                          </span>
                        </td>
                        <td className="px-4 py-2 font-mono text-xs text-zinc-400">{room.classId}</td>
                        <td className="px-4 py-2 text-right font-medium text-white">
                          {room.participantCount}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}

function BigNumberCard({
  label,
  value,
  loading,
  icon,
  accent,
}: {
  label: string;
  value: number | null;
  loading: boolean;
  icon: React.ReactNode;
  accent: string;
}) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-[#2c2e35] p-5">
      <div className={`flex items-center gap-2 ${accent}`}>
        {icon}
        <span className="text-xs uppercase tracking-wider">{label}</span>
      </div>
      <div className="mt-3 text-4xl font-bold tabular-nums">
        {loading && value === null ? (
          <span className="inline-block h-8 w-16 animate-pulse rounded bg-zinc-700/50" />
        ) : (
          (value ?? 0).toLocaleString()
        )}
      </div>
    </div>
  );
}
