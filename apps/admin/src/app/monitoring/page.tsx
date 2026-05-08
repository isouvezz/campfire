'use client';

import { useCallback, useEffect, useState } from 'react';
import { AdminSidebar } from '@/components/AdminSidebar';
import { Breadcrumb } from '@/components/Breadcrumb';
import { RefreshCw, Server, Database, Wifi, Video, Activity, Users, Cpu, MemoryStick, HardDrive, AlertTriangle } from 'lucide-react';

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

const STATUS_COLORS: Record<string, { bg: string; border: string; text: string; dot: string }> = {
  healthy: { bg: 'bg-green-500/10', border: 'border-green-500/20', text: 'text-green-400', dot: 'bg-green-400' },
  degraded: { bg: 'bg-yellow-500/10', border: 'border-yellow-500/20', text: 'text-yellow-400', dot: 'bg-yellow-400' },
  down: { bg: 'bg-red-500/10', border: 'border-red-500/20', text: 'text-red-400', dot: 'bg-red-400' },
};

const STATUS_LABELS: Record<string, string> = {
  healthy: '정상',
  degraded: '부분 장애',
  down: '중단',
};

function HealthCard({ label, status, icon: Icon, detail }: { label: string; status: string; icon: React.ElementType; detail?: string }) {
  const colors = STATUS_COLORS[status] ?? STATUS_COLORS['down']!;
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
          <span className={`text-xs font-medium ${colors.text}`}>{STATUS_LABELS[status] ?? status}</span>
        </div>
      </div>
    </div>
  );
}

function CapacityBar({ current, max, pct }: { current: number; max: number; pct: number }) {
  const color = pct < 60 ? 'bg-green-500' : pct < 80 ? 'bg-yellow-500' : 'bg-red-500';
  const textColor = pct < 60 ? 'text-green-400' : pct < 80 ? 'text-yellow-400' : 'text-red-400';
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
        <div className={`h-full rounded-full transition-all duration-500 ${color}`} style={{ width: `${Math.min(pct, 100)}%` }} />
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
  return (
    <div className={`rounded-xl border p-4 ${isOk ? 'border-zinc-800 bg-[#2c2e35]' : 'border-red-800/50 bg-red-950/20'}`}>
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className={`inline-block h-2 w-2 rounded-full ${isOk ? 'bg-green-400' : 'bg-red-400'}`} />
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

// role별 OCPU 추정 — load 임계 색상 결정 시 사용. 정확치는 spec 기준.
const ROLE_OCPUS: Record<string, number> = { main: 2, egress: 24, livekit: 16 };
const ROLE_LABEL: Record<string, string> = { main: '메인 (web/postgres/redis)', egress: '녹화 (egress)', livekit: '화상 (SFU)', unknown: '미분류' };
const ROLE_BADGE_COLOR: Record<string, string> = {
  main: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  egress: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  livekit: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  unknown: 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30',
};

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

function loadColor(load: number | null, cpus: number = 2): string {
  if (load === null) return 'text-zinc-400';
  if (load > cpus * 1.5) return 'text-red-400';
  if (load > cpus * 0.8) return 'text-yellow-400';
  return 'text-green-400';
}

function pctColor(pct: number | null): string {
  if (pct === null) return 'text-zinc-400';
  if (pct >= 85) return 'text-red-400';
  if (pct >= 70) return 'text-yellow-400';
  return 'text-green-400';
}

function HostCard({ host }: { host: HostInfo }) {
  const cpus = ROLE_OCPUS[host.role] ?? 2;
  const loadCritical = host.load15 !== null && host.load15 > cpus * 1.5;
  return (
    <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Cpu size={16} className="text-zinc-400" />
          <h3 className="text-sm font-semibold text-white truncate" title={host.instance}>{host.instance}</h3>
        </div>
        <div className="flex items-center gap-2">
          <span className={`rounded border px-2 py-0.5 text-[10px] font-medium ${ROLE_BADGE_COLOR[host.role] ?? ROLE_BADGE_COLOR['unknown']}`}>
            {ROLE_LABEL[host.role] ?? host.role}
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
          <span className="font-semibold text-zinc-400">평균 부하 (load avg)</span> — {cpus} vCPU 기준 <span className="text-green-400">{cpus} 미만 정상</span>, <span className="text-yellow-400">{cpus}~{cpus * 1.5} 주의</span>, <span className="text-red-400">{cpus * 1.5} 초과 과부하</span>.
        </p>
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: '1분', val: host.load1 },
            { label: '5분', val: host.load5 },
            { label: '15분', val: host.load15 },
          ].map((x) => (
            <div key={x.label} className="rounded-lg bg-zinc-900/40 p-3 text-center">
              <div className="text-[10px] text-zinc-500">{x.label} 평균</div>
              <div className={`mt-1 text-lg font-bold ${loadColor(x.val, cpus)}`}>
                {x.val !== null ? x.val.toFixed(2) : '—'}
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
            {host.cpuPercent !== null ? `${host.cpuPercent.toFixed(0)}%` : '—'}
          </div>
        </div>
        <div className="rounded-lg bg-zinc-900/40 p-3" title="실제 사용 중인 메모리">
          <div className="text-[10px] text-zinc-500 flex items-center gap-1"><MemoryStick size={10} /> 메모리</div>
          <div className={`mt-1 text-lg font-bold ${pctColor(host.memPercent)}`}>
            {host.memPercent !== null ? `${host.memPercent}%` : '—'}
          </div>
          <div className="text-[10px] text-zinc-600 mt-0.5">{formatBytes(host.memUsedBytes)} / {formatBytes(host.memTotalBytes)}</div>
        </div>
        <div className="rounded-lg bg-zinc-900/40 p-3" title="루트 파일시스템 (/) 사용률">
          <div className="text-[10px] text-zinc-500 flex items-center gap-1"><HardDrive size={10} /> 디스크</div>
          <div className={`mt-1 text-lg font-bold ${pctColor(host.diskPercent)}`}>
            {host.diskPercent !== null ? `${host.diskPercent}%` : '—'}
          </div>
          <div className="text-[10px] text-zinc-600 mt-0.5">{formatBytes(host.diskUsedBytes)} / {formatBytes(host.diskTotalBytes)}</div>
        </div>
      </div>
    </div>
  );
}

function HostsOverview({ data }: { data: HostMetricsData }) {
  const r = data.recording;
  const recColor = r.utilizationPct >= 100 ? 'bg-red-500' : r.utilizationPct >= 70 ? 'bg-yellow-500' : 'bg-green-500';

  return (
    <div className="space-y-4">
      {/* 합산 요약 + 녹화 capacity */}
      <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Server size={16} className="text-zinc-400" />
            <h2 className="text-sm font-semibold text-white">인프라 요약</h2>
          </div>
          <span className="text-[11px] text-zinc-500">{data.hosts.length}개 호스트</span>
        </div>
        <div>
          <div className="mb-2 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Video size={13} className="text-zinc-400" />
              <span className="text-xs font-medium text-white">진행 중 자동 녹화</span>
            </div>
            <span className={`text-xs font-bold ${r.utilizationPct >= 100 ? 'text-red-400' : r.utilizationPct >= 70 ? 'text-yellow-400' : 'text-green-400'}`}>
              {r.active} / {r.capacity}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
            <div className={`h-full rounded-full transition-all duration-500 ${recColor}`} style={{ width: `${Math.min(r.utilizationPct, 100)}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-zinc-500">
            egress 호스트 {r.egressHostCount}대 × 8건 = capacity {r.capacity}건. 초과 시 큐 대기 후 5분 timeout → status=FAILED.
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
                  {c.cpuPercent.toFixed(1)}%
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
  const [health, setHealth] = useState<HealthData | null>(null);
  const [hostMetrics, setHostMetrics] = useState<HostMetricsData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);

  const loadHealth = useCallback(async () => {
    setIsLoading(true);
    try {
      const [healthRes, metricsRes] = await Promise.all([
        fetch('/admin/api/v1/admin/monitoring'),
        fetch('/admin/api/v1/admin/monitoring/host-metrics'),
      ]);
      const healthJson = await healthRes.json();
      if (healthJson.data) setHealth(healthJson.data);
      const metricsJson = await metricsRes.json().catch(() => null);
      // 호스트 메트릭은 실패해도 페이지 로딩은 계속 (containers/services는 별도 source).
      // 실패 시 명시적으로 null로 set해 UI에서 "메트릭 조회 실패" 안내 가능.
      setHostMetrics(metricsJson?.data ?? null);
      setLastChecked(new Date());
    } catch (err) {
      console.warn('[monitoring] loadHealth 실패', err);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => { loadHealth(); }, [loadHealth]);
  useEffect(() => {
    const interval = setInterval(loadHealth, 30000);
    return () => clearInterval(interval);
  }, [loadHealth]);

  function checkStatus(c?: CheckResult): string {
    if (!c) return 'down';
    if (c.status === 'ok') return 'healthy';
    if (c.status === 'degraded') return 'degraded';
    return 'down';
  }

  const nodes = health?.livekitNodes ?? [];
  const cluster = health?.clusterStats;
  const livekitDetail = cluster ? `${cluster.upNodes}/${cluster.totalNodes} 노드 정상` : undefined;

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
            {/* Row 1: Infrastructure health cards */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <HealthCard label="전체 상태" status={health.healthy ? 'healthy' : 'degraded'} icon={Server} />
              <HealthCard label="PostgreSQL" status={checkStatus(health.checks.postgres)} icon={Database}
                detail={health.checks.postgres?.latencyMs ? `${health.checks.postgres.latencyMs}ms` : undefined} />
              <HealthCard label="Redis" status={checkStatus(health.checks.redis)} icon={Wifi}
                detail={health.checks.redis?.latencyMs ? `${health.checks.redis.latencyMs}ms` : undefined} />
              <HealthCard label="LiveKit 클러스터" status={checkStatus(health.checks.livekit)} icon={Video} detail={livekitDetail} />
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

            {/* Grafana placeholder */}
            <div className="rounded-xl border border-zinc-800 bg-[#2c2e35] p-6">
              <h3 className="mb-4 text-sm font-semibold text-white">상세 모니터링</h3>
              <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-zinc-700 bg-zinc-900">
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
