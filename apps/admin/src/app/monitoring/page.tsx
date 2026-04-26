'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { Breadcrumb } from '@/components/Breadcrumb';
import { RefreshCw, Server, Database, Wifi, Video } from 'lucide-react';

interface CheckResult {
  status: string;
  latencyMs?: number;
  error?: string;
}

interface HealthStatus {
  healthy: boolean;
  checks: {
    postgres: CheckResult;
    redis: CheckResult;
    livekit: CheckResult;
  };
}

const STATUS_COLORS: Record<string, { bg: string; text: string; dot: string }> = {
  healthy: { bg: 'bg-green-500/10', text: 'text-green-400', dot: 'bg-green-400' },
  degraded: { bg: 'bg-yellow-500/10', text: 'text-yellow-400', dot: 'bg-yellow-400' },
  down: { bg: 'bg-red-500/10', text: 'text-red-400', dot: 'bg-red-400' },
};

const STATUS_LABELS: Record<string, string> = {
  healthy: '정상',
  degraded: '성능 저하',
  down: '중단',
};

function HealthCard({ label, status, icon: Icon }: { label: string; status: string; icon: React.ElementType }) {
  const colors = STATUS_COLORS[status] ?? { bg: 'bg-red-500/10', text: 'text-red-400', dot: 'bg-red-400' };
  return (
    <div className={`rounded-xl border border-zinc-800 ${colors.bg} p-5`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Icon size={20} className={colors.text} />
          <span className="text-sm font-medium text-white">{label}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-block h-2.5 w-2.5 rounded-full ${colors.dot}`} />
          <span className={`text-xs font-medium ${colors.text}`}>{STATUS_LABELS[status] ?? status}</span>
        </div>
      </div>
    </div>
  );
}

export default function MonitoringPage() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);

  const loadHealth = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/admin/api/v1/admin/monitoring');
      // 503도 데이터를 반환하므로 파싱 (unhealthy 상태 표시)
      const json = await res.json();
      if (json.data) {
        setHealth(json.data);
        setLastChecked(new Date());
      }
    } catch { /* ignore */ }
    setIsLoading(false);
  }, []);

  useEffect(() => { loadHealth(); }, [loadHealth]);

  // Auto-refresh every 30 seconds
  useEffect(() => {
    const interval = setInterval(loadHealth, 30000);
    return () => clearInterval(interval);
  }, [loadHealth]);

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="monitoring" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '서버 모니터링' }]} />
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">서버 모니터링</h1>
            <p className="mt-1 text-sm text-zinc-500">
              시스템 상태 확인
              {lastChecked && (
                <span className="ml-2 text-zinc-600">
                  (마지막 확인: {lastChecked.toLocaleTimeString('ko-KR')})
                </span>
              )}
            </p>
          </div>
          <button onClick={loadHealth} className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-2 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-white">
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
            새로고침
          </button>
        </div>

        {isLoading && !health ? (
          <div className="grid grid-cols-2 gap-4">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="animate-pulse rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
                <div className="h-5 w-32 rounded bg-zinc-700" />
              </div>
            ))}
          </div>
        ) : health ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4">
              <HealthCard label="전체 상태" status={health.healthy ? 'healthy' : 'degraded'} icon={Server} />
              <HealthCard label="PostgreSQL" status={health.checks.postgres?.status === 'ok' ? 'healthy' : 'down'} icon={Database} />
              <HealthCard label="Redis" status={health.checks.redis?.status === 'ok' ? 'healthy' : 'down'} icon={Wifi} />
              <HealthCard label="LiveKit" status={health.checks.livekit?.status === 'ok' ? 'healthy' : health.checks.livekit?.status === 'error' ? 'down' : 'degraded'} icon={Video} />
            </div>

            {/* Grafana embed placeholder */}
            <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-6">
              <h3 className="mb-4 text-sm font-semibold text-white">상세 모니터링</h3>
              <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-zinc-700 bg-zinc-900">
                <p className="text-sm text-zinc-600">Grafana 대시보드 연동 예정</p>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 text-zinc-500">
            <Server size={40} className="mb-3 opacity-30" />
            <p className="text-sm">상태를 불러올 수 없습니다</p>
            <button onClick={loadHealth} className="mt-3 rounded-lg bg-orange-600 px-4 py-2 text-sm text-white hover:bg-orange-500">다시 시도</button>
          </div>
        )}
      </main>
    </div>
  );
}
