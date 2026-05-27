'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { Breadcrumb } from '@/components/Breadcrumb';
import { RefreshCw, Server, Database, Wifi, Video, Activity, Users, Cpu, MemoryStick, HardDrive, AlertTriangle } from 'lucide-react';
import {
  formatBytes,
  loadColor,
  pctColor,
  recCapacityClasses,
  mapHealthStatus,
  getStatusPalette,
  getStatusLabel,
  clusterCapacityClasses,
  getRoleOcpus,
  getRoleLabel,
  getRoleBadgeClass,
  isLoadCritical,
  nodeCardClasses,
  formatLoadAvg,
  formatLivekitClusterDetail,
  formatLastCheckedKR,
  formatRecCapacityRatio,
  formatHostPercent,
  formatLatencyDetail,
  capacityBarWidth,
  formatRecCapacityHelpText,
  getLoadAvgCells,
  getLoadAvgThresholdLabels,
  formatHostsCountLabel,
  mapOverallHealthStatus,
  getRefreshIconClass,
} from './_lib';

interface CheckResult {
  status: 'ok' | 'error' | 'degraded';
  latencyMs?: number;
  error?: string;
  details?: { roomCount?: number; participantCount?: number };
}

interface NodeResult {
  id: string;
  label: string;
  url: string;
  status: 'ok' | 'error';
  latencyMs: number;
  roomCount: number;
  participantCount: number;
  error?: string;
}

interface ClusterStats {
  totalNodes: number;
  upNodes: number;
  totalRooms: number;
  totalParticipants: number;
  maxCapacity: number;
  utilizationPct: number;
}

interface HealthData {
  healthy: boolean;
  checks: {
    postgres: CheckResult;
    redis: CheckResult;
    livekit: CheckResult;
  };
  livekitNodes?: NodeResult[];
  clusterStats?: ClusterStats;
  timestamp: string;
}

function HealthCard({ label, status, icon: Icon, detail }: { label: string; status: string; icon: React.ElementType; detail?: string }) {
  const colors = getStatusPalette(status);
  return (
    <div className={`rounded-xl border ${colors.border} ${colors.bg} p-5`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Icon size={20} className={colors.text} />
          <div>
            <span className="text-sm font-medium text-white">{label}</span>
            {detail && <p className="mt-0.5 text-[10px] text-zinc-500">{detail}</p>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-block h-2.5 w-2.5 rounded-full ${colors.dot}`} />
          <span className={`text-xs font-medium ${colors.text}`}>{getStatusLabel(status)}</span>
        </div>
      </div>
    </div>
  );
}

function CapacityBar({ current, max, pct }: { current: number; max: number; pct: number }) {
  const { bg: color, text: textColor } = clusterCapacityClasses(pct);
  return (
    <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity size={16} className="text-zinc-400" />
          <span className="text-sm font-medium text-white">클러스터 용량</span>
        </div>
        <span className={`text-sm font-bold ${textColor}`}>{pct}%</span>
      </div>
      <div className="h-3 overflow-hidden rounded-full bg-zinc-800">
        <div className={`h-full rounded-full transition-all duration-500 ${color}`} style={{ width: capacityBarWidth(pct) }} />
      </div>
      <div className="mt-2 flex items-center justify-between text-xs text-zinc-500">
        <span>현재 {current}명</span>
        <span>최대 {max}명</span>
      </div>
    </div>
  );
}

function NodeCard({ node }: { node: NodeResult }) {
  const isOk = node.status === 'ok';
  const cls = nodeCardClasses(isOk);
  return (
    <div className={`rounded-xl border p-4 ${cls.border} ${cls.bg}`}>
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className={`inline-block h-2 w-2 rounded-full ${cls.dot}`} />
          <span className="text-sm font-medium text-white">{node.label}</span>
        </div>
        {isOk && <span className="text-[10px] text-zinc-600">{node.latencyMs}ms</span>}
      </div>
      <p className="mb-2 truncate text-[10px] text-zinc-600">{node.url}</p>
      {isOk ? (
        <div className="flex gap-4">
          <div>
            <div className="text-lg font-bold text-white">{node.roomCount}</div>
            <div className="text-[10px] text-zinc-500">활성 방</div>
          </div>
          <div>
            <div className="text-lg font-bold text-white">{node.participantCount}</div>
            <div className="text-[10px] text-zinc-500">참여자</div>
          </div>
        </div>
      ) : (
        <p className="text-xs text-red-400">{node.error ?? '연결 실패'}</p>
      )}
    </div>
  );
}

interface HostInfo {
  instance: string;
  role: string; // 'main' | 'egress' | 'livekit' | 'unknown'
  load1: number | null;
  load5: number | null;
  load15: number | null;
  cpuPercent: number | null;
  memUsedBytes: number | null;
  memTotalBytes: number | null;
  memPercent: number | null;
  diskUsedBytes: number | null;
  diskTotalBytes: number | null;
  diskPercent: number | null;
}
interface ContainerMetric { name: string; cpuPercent: number; memBytes: number; }
interface RecordingCapacity { active: number; capacity: number; utilizationPct: number; egressHostCount: number; }
interface HostMetricsData { hosts: HostInfo[]; containers: ContainerMetric[]; recording: RecordingCapacity; timestamp: string; }

function HostCard({ host }: { host: HostInfo }) {
  const cpus = getRoleOcpus(host.role);
  const loadCritical = isLoadCritical(host.load15, cpus);
  const thresholds = getLoadAvgThresholdLabels(cpus);
  return (
    <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Cpu size={16} className="text-zinc-400" />
          <h3 className="text-sm font-semibold text-white truncate" title={host.instance}>{host.instance}</h3>
        </div>
        <div className="flex items-center gap-2">
          <span className={`rounded border px-2 py-0.5 text-[10px] font-medium ${getRoleBadgeClass(host.role)}`}>
            {getRoleLabel(host.role)}
          </span>
          {loadCritical && (
            <span className="flex items-center gap-1 rounded bg-red-900/30 px-2 py-0.5 text-[11px] font-semibold text-red-300">
              <AlertTriangle size={11} /> 과부하
            </span>
          )}
        </div>
      </div>

      {/* load avg — role별 cpus에 따라 임계 다름 */}
      <div>
        <p className="mb-2 text-[11px] text-zinc-500">
          <span className="font-semibold text-zinc-400">평균 부하 (load avg)</span> — {thresholds.prefix} <span className="text-green-400">{thresholds.normal}</span>, <span className="text-yellow-400">{thresholds.warn}</span>, <span className="text-red-400">{thresholds.critical}</span>.
        </p>
        <div className="grid grid-cols-3 gap-3">
          {getLoadAvgCells(host).map((x) => (
            <div key={x.label} className="rounded-lg bg-zinc-900/40 p-3 text-center">
              <div className="text-[10px] text-zinc-500">{x.label} 평균</div>
              <div className={`mt-1 text-lg font-bold ${loadColor(x.val, cpus)}`}>
                {formatLoadAvg(x.val)}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* CPU / Mem / Disk */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-lg bg-zinc-900/40 p-3" title="5분 평균 CPU 사용률 (idle 제외)">
          <div className="text-[10px] text-zinc-500 flex items-center gap-1"><Cpu size={10} /> CPU</div>
          <div className={`mt-1 text-lg font-bold ${pctColor(host.cpuPercent)}`}>
            {formatHostPercent(host.cpuPercent, 0)}
          </div>
        </div>
        <div className="rounded-lg bg-zinc-900/40 p-3" title="실제 사용 중인 메모리">
          <div className="text-[10px] text-zinc-500 flex items-center gap-1"><MemoryStick size={10} /> 메모리</div>
          <div className={`mt-1 text-lg font-bold ${pctColor(host.memPercent)}`}>
            {formatHostPercent(host.memPercent)}
          </div>
          <div className="text-[10px] text-zinc-600 mt-0.5">{formatBytes(host.memUsedBytes)} / {formatBytes(host.memTotalBytes)}</div>
        </div>
        <div className="rounded-lg bg-zinc-900/40 p-3" title="루트 파일시스템 (/) 사용률">
          <div className="text-[10px] text-zinc-500 flex items-center gap-1"><HardDrive size={10} /> 디스크</div>
          <div className={`mt-1 text-lg font-bold ${pctColor(host.diskPercent)}`}>
            {formatHostPercent(host.diskPercent)}
          </div>
          <div className="text-[10px] text-zinc-600 mt-0.5">{formatBytes(host.diskUsedBytes)} / {formatBytes(host.diskTotalBytes)}</div>
        </div>
      </div>
    </div>
  );
}

function HostsOverview({ data }: { data: HostMetricsData }) {
  const r = data.recording;
  const recClasses = recCapacityClasses(r.utilizationPct);

  return (
    <div className="space-y-4">
      {/* 합산 요약 + 녹화 capacity */}
      <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Server size={16} className="text-zinc-400" />
            <h2 className="text-sm font-semibold text-white">인프라 요약</h2>
          </div>
          <span className="text-[11px] text-zinc-500">{formatHostsCountLabel(data.hosts.length)}</span>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Video size={13} className="text-zinc-400" />
              <span className="text-xs font-medium text-white">진행 중 자동 녹화</span>
            </div>
            <span className={`text-xs font-bold ${recClasses.text}`}>
              {formatRecCapacityRatio(r.active, r.capacity)}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
            <div className={`h-full rounded-full transition-all duration-500 ${recClasses.bg}`} style={{ width: capacityBarWidth(r.utilizationPct) }} />
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">
            {formatRecCapacityHelpText(r)}
          </p>
        </div>
      </div>

      {/* 호스트별 카드 그리드 */}
      {data.hosts.length === 0 && (
        <div className="rounded-xl border border-yellow-500/30 bg-yellow-500/5 p-5 text-sm text-yellow-300">
          호스트 metric을 받지 못했습니다. prometheus targets 설정 확인 필요.
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {data.hosts.map((host) => (
          <HostCard key={host.instance} host={host} />
        ))}
      </div>

      {/* container top */}
      {data.containers.length > 0 && (
        <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5">
          <div className="mb-1 text-sm font-semibold text-white">컨테이너 CPU Top {data.containers.length}</div>
          <p className="mb-2 text-[11px] text-zinc-500">최근 5분 평균 CPU 사용률. 단일 컨테이너 과점 시 다른 서비스 영향 (예: egress 100% → SFU/web starvation).</p>
          <div className="space-y-1">
            {data.containers.map((c) => (
              <div key={c.name} className="flex items-center justify-between rounded bg-zinc-900/40 px-2.5 py-1.5">
                <span className="font-mono text-[11px] text-zinc-300 truncate flex-1">{c.name}</span>
                <span className="text-[11px] text-zinc-500 mr-3">{formatBytes(c.memBytes)}</span>
                <span className={`w-12 text-right text-xs font-bold ${pctColor(c.cpuPercent)}`}>
                  {formatHostPercent(c.cpuPercent, 1)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function MonitoringPage() {
  useSession(); // mounted for session refresh side-effects
  const [health, setHealth] = useState<HealthData | null>(null);
  const [hostMetrics, setHostMetrics] = useState<HostMetricsData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);

  const loadHealth = useCallback(async () => {
    setIsLoading(true);
    try {
      // health endpoint를 먼저 확인. 401/403 등 인증 실패 시 host-metrics는 시도하지 않아
      // 동일 사유의 두 번째 콘솔 에러를 방지 (basic health도 못 받으면 detailed metric 의미 없음).
      const healthRes = await fetch('/admin/api/v1/admin/server-health');
      if (healthRes.ok) {
        const healthJson = await healthRes.json();
        if (healthJson.data) setHealth(healthJson.data);
        const metricsRes = await fetch('/admin/api/v1/admin/server-health/host-metrics');
        const metricsJson = await metricsRes.json().catch(() => null);
        // 호스트 메트릭은 실패해도 페이지 로딩은 계속 (containers/services는 별도 source).
        // 실패 시 명시적으로 null로 set해 UI에서 "메트릭 조회 실패" 안내 가능.
        setHostMetrics(metricsJson?.data ?? null);
      }
      setLastChecked(new Date());
    } catch (err) {
      console.warn('[monitoring] loadHealth 실패', err);
    }
    setIsLoading(false);
  }, []);

  // hotfix 2026-05-10: prod의 /admin/api/auth/session 400 응답 → status가 'loading' 머물거나
  // 'authenticated' 도달 안 함 → useSession 게이트가 fetch 안 실행, 페이지 영구 스켈레톤.
  // 게이트 제거하고 mount-once fetch + 30s polling 복원 (PR #175 이전 동작).
  useEffect(() => {
    loadHealth();
  }, [loadHealth]);
  useEffect(() => {
    const interval = setInterval(loadHealth, 30000);
    return () => clearInterval(interval);
  }, [loadHealth]);

  const nodes = health?.livekitNodes ?? [];
  const cluster = health?.clusterStats;
  const livekitDetail = formatLivekitClusterDetail(cluster);

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="server-health" />
      <main className="flex-1 p-8">
        <Breadcrumb items={[{ label: '대시보드', href: '/' }, { label: '서버 모니터링' }]} />
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-white">서버 모니터링</h1>
            <p className="mt-1 text-sm text-zinc-500">
              시스템 상태 확인
              {lastChecked && (
                <span className="ml-2 text-zinc-600">
                  (마지막 확인: {formatLastCheckedKR(lastChecked)})
                </span>
              )}
            </p>
          </div>
          <button onClick={loadHealth} disabled={isLoading} className="flex items-center gap-1.5 rounded-lg bg-zinc-800 px-3 py-2 text-xs text-zinc-400 hover:bg-zinc-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-50">
            <RefreshCw size={14} className={getRefreshIconClass(isLoading)} />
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
            {/* Row 1: Infrastructure health cards */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <HealthCard label="전체 상태" status={mapOverallHealthStatus(health.healthy)} icon={Server} />
              <HealthCard label="PostgreSQL" status={mapHealthStatus(health.checks.postgres)} icon={Database}
                detail={formatLatencyDetail(health.checks.postgres?.latencyMs)} />
              <HealthCard label="Redis" status={mapHealthStatus(health.checks.redis)} icon={Wifi}
                detail={formatLatencyDetail(health.checks.redis?.latencyMs)} />
              <HealthCard label="LiveKit 클러스터" status={mapHealthStatus(health.checks.livekit)} icon={Video} detail={livekitDetail} />
            </div>

            {/* Row 1.5: Host resource panel (PR B) — 본 incident root cause인 호스트 CPU 부하 가시화 */}
            {hostMetrics && <HostsOverview data={hostMetrics} />}

            {/* Row 2: Cluster capacity bar */}
            {cluster && (
              <CapacityBar current={cluster.totalParticipants} max={cluster.maxCapacity} pct={cluster.utilizationPct} />
            )}

            {/* Row 3: Per-node cards */}
            {nodes.length > 0 && (
              <div>
                <div className="mb-3 flex items-center gap-2">
                  <Users size={16} className="text-zinc-400" />
                  <h2 className="text-sm font-semibold text-white">LiveKit 노드 ({nodes.length})</h2>
                </div>
                <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                  {nodes.map((node) => (
                    <NodeCard key={node.id} node={node} />
                  ))}
                </div>
              </div>
            )}

            {/* Grafana 임베디드 대시보드 */}
            <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-6">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">상세 모니터링</h3>
                <a
                  href="/grafana/d/campfire-overview/campfire-overview"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-zinc-500 hover:text-zinc-300"
                >
                  Grafana에서 열기 ↗
                </a>
              </div>
              <iframe
                src="/grafana/d/campfire-overview/campfire-overview?orgId=1&kiosk=tv&theme=dark&refresh=30s"
                title="Campfire Overview Dashboard"
                className="h-[720px] w-full rounded-lg border-0 bg-zinc-900"
                allow="fullscreen"
                loading="lazy"
              />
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
