import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

/**
 * 호스트 + 컨테이너 metric — Prometheus query 후 가공.
 *
 * ADR-007 Phase 1+ 멀티 호스트 지원. instance 라벨로 호스트별 그룹핑해
 * `hosts: HostInfo[]` 배열 반환. role 라벨(main/egress/livekit)도 함께 노출.
 *
 * 데이터 소스:
 * - node-exporter: node_load*, node_memory_*, node_filesystem_*, node_cpu_seconds_total
 * - cadvisor: container_cpu_usage_seconds_total, container_memory_working_set_bytes
 * - DB Recording: 진행 중 녹화 수 (capacity 게이지용)
 *
 * 녹화 capacity = 호스트 수 (role=egress) × `RECORDING_CAPACITY_PER_EGRESS_HOST`.
 * Sprint 1: egress 1대 × 8 = 8건. Phase 2 N대 추가 시 자동 확장.
 */

const PROMETHEUS_URL = process.env['PROMETHEUS_URL'] ?? 'http://prometheus:9090/prometheus';
// egress 호스트 1대당 동시 녹화 capacity. spec 2026-05-08-egress-separation 기준 8건.
const RECORDING_CAPACITY_PER_EGRESS_HOST = 8;
// Sprint 1 진입 전 단일 호스트(메인)에 egress 동거 시점에는 RECORDING_CAPACITY_FALLBACK 사용.
// egress 호스트가 prometheus targets에 없으면 fallback.
const RECORDING_CAPACITY_FALLBACK = 2;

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

interface ContainerMetric {
  name: string;
  cpuPercent: number;
  memBytes: number;
}

interface RecordingCapacity {
  active: number;
  capacity: number;
  utilizationPct: number;
  egressHostCount: number;
}

interface PromResultRow {
  metric?: Record<string, string>;
  value?: [number, string];
}

async function promQuery(query: string): Promise<PromResultRow[]> {
  try {
    const res = await fetch(`${PROMETHEUS_URL}/api/v1/query?query=${encodeURIComponent(query)}`);
    if (!res.ok) return [];
    const json = await res.json() as { data?: { result?: PromResultRow[] } };
    return json.data?.result ?? [];
  } catch {
    return [];
  }
}

/**
 * instance 라벨로 그룹핑된 결과 set을 HostInfo Map에 누적.
 * 같은 instance가 여러 metric에서 등장하면 같은 entry에 누적.
 */
function accumulate(
  hostsMap: Map<string, HostInfo>,
  result: PromResultRow[],
  field: keyof Omit<HostInfo, 'instance' | 'role'>,
) {
  for (const row of result) {
    const inst = row.metric?.['instance'];
    if (!inst || !row.value) continue;
    const role = row.metric?.['role'] ?? 'unknown';
    if (!hostsMap.has(inst)) {
      hostsMap.set(inst, {
        instance: inst,
        role,
        load1: null, load5: null, load15: null, cpuPercent: null,
        memUsedBytes: null, memTotalBytes: null, memPercent: null,
        diskUsedBytes: null, diskTotalBytes: null, diskPercent: null,
      });
    }
    // role 라벨이 비어있던 entry에 나중에 채워진 경우 갱신.
    const entry = hostsMap.get(inst)!;
    if (entry.role === 'unknown' && role !== 'unknown') entry.role = role;

    const v = parseFloat(row.value[1]);
    if (Number.isFinite(v)) {
      (entry as unknown as Record<string, number>)[field] = v;
    }
  }
}

async function fetchHostsMetrics(): Promise<HostInfo[]> {
  const [load1, load5, load15, cpuIdle, memAvail, memTotal, fsAvail, fsSize] = await Promise.all([
    promQuery('node_load1'),
    promQuery('node_load5'),
    promQuery('node_load15'),
    promQuery('100 - (avg by (instance, role)(rate(node_cpu_seconds_total{mode="idle"}[5m])) * 100)'),
    promQuery('node_memory_MemAvailable_bytes'),
    promQuery('node_memory_MemTotal_bytes'),
    promQuery('node_filesystem_avail_bytes{mountpoint="/",fstype="ext4"}'),
    promQuery('node_filesystem_size_bytes{mountpoint="/",fstype="ext4"}'),
  ]);

  const hostsMap = new Map<string, HostInfo>();
  accumulate(hostsMap, load1, 'load1');
  accumulate(hostsMap, load5, 'load5');
  accumulate(hostsMap, load15, 'load15');
  accumulate(hostsMap, cpuIdle, 'cpuPercent');

  // 메모리·디스크는 raw bytes로 받아서 계산 후 set.
  const memAvailMap = new Map<string, number>();
  const memTotalMap = new Map<string, number>();
  const fsAvailMap = new Map<string, number>();
  const fsSizeMap = new Map<string, number>();
  for (const r of memAvail) {
    const inst = r.metric?.['instance'];
    if (inst && r.value) memAvailMap.set(inst, parseFloat(r.value[1]));
  }
  for (const r of memTotal) {
    const inst = r.metric?.['instance'];
    if (inst && r.value) memTotalMap.set(inst, parseFloat(r.value[1]));
  }
  for (const r of fsAvail) {
    const inst = r.metric?.['instance'];
    if (inst && r.value) fsAvailMap.set(inst, parseFloat(r.value[1]));
  }
  for (const r of fsSize) {
    const inst = r.metric?.['instance'];
    if (inst && r.value) fsSizeMap.set(inst, parseFloat(r.value[1]));
  }

  // 메모리·디스크 metric만 있고 다른 metric은 없는 instance도 있을 수 있어 별도 ensureEntry 처리.
  function ensureEntry(inst: string, role: string): HostInfo {
    if (!hostsMap.has(inst)) {
      hostsMap.set(inst, {
        instance: inst, role,
        load1: null, load5: null, load15: null, cpuPercent: null,
        memUsedBytes: null, memTotalBytes: null, memPercent: null,
        diskUsedBytes: null, diskTotalBytes: null, diskPercent: null,
      });
    }
    return hostsMap.get(inst)!;
  }

  for (const [inst, total] of memTotalMap.entries()) {
    const role = memAvail.find((r) => r.metric?.['instance'] === inst)?.metric?.['role'] ?? 'unknown';
    const entry = ensureEntry(inst, role);
    entry.memTotalBytes = total;
    const avail = memAvailMap.get(inst);
    if (avail !== undefined) {
      entry.memUsedBytes = total - avail;
      entry.memPercent = total > 0 ? Math.round(((total - avail) / total) * 100) : null;
    }
  }

  for (const [inst, size] of fsSizeMap.entries()) {
    const role = fsAvail.find((r) => r.metric?.['instance'] === inst)?.metric?.['role'] ?? 'unknown';
    const entry = ensureEntry(inst, role);
    entry.diskTotalBytes = size;
    const avail = fsAvailMap.get(inst);
    if (avail !== undefined) {
      entry.diskUsedBytes = size - avail;
      entry.diskPercent = size > 0 ? Math.round(((size - avail) / size) * 100) : null;
    }
  }

  // role 우선순위 정렬 — main → egress → livekit → stt → unknown.
  const ROLE_ORDER: Record<string, number> = { main: 0, egress: 1, livekit: 2, stt: 3, unknown: 9 };
  return Array.from(hostsMap.values()).sort((a, b) => {
    const ra = ROLE_ORDER[a.role] ?? 8;
    const rb = ROLE_ORDER[b.role] ?? 8;
    if (ra !== rb) return ra - rb;
    return a.instance.localeCompare(b.instance);
  });
}

async function fetchTopContainers(limit = 5): Promise<ContainerMetric[]> {
  const cpu = await promQuery('topk(10, sum by (name)(rate(container_cpu_usage_seconds_total{name!=""}[5m])) * 100)');
  const mem = await promQuery('sum by (name)(container_memory_working_set_bytes{name!=""})');

  const memMap = new Map<string, number>();
  for (const r of mem) {
    if (r.metric?.['name'] && r.value) {
      memMap.set(r.metric['name'], parseFloat(r.value[1]));
    }
  }

  const items: ContainerMetric[] = [];
  for (const r of cpu) {
    if (!r.metric?.['name'] || !r.value) continue;
    items.push({
      name: r.metric['name'],
      cpuPercent: parseFloat(r.value[1]),
      memBytes: memMap.get(r.metric['name']) ?? 0,
    });
  }
  items.sort((a, b) => b.cpuPercent - a.cpuPercent);
  return items.slice(0, limit);
}

async function fetchRecordingCapacity(hosts: HostInfo[]): Promise<RecordingCapacity> {
  const active = await prisma.recording.count({
    where: { status: { in: ['STARTING', 'ACTIVE', 'ENDING'] } },
  });
  // 녹화 capacity = role=egress 호스트 수 × per-host capacity.
  // egress 호스트가 0이면(Sprint 1 진입 전) fallback 2건 (메인 동거 시).
  const egressHostCount = hosts.filter((h) => h.role === 'egress').length;
  const capacity = egressHostCount > 0
    ? egressHostCount * RECORDING_CAPACITY_PER_EGRESS_HOST
    : RECORDING_CAPACITY_FALLBACK;
  return {
    active,
    capacity,
    utilizationPct: capacity > 0 ? Math.round((active / capacity) * 100) : 0,
    egressHostCount,
  };
}

export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const hosts = await fetchHostsMetrics();
  const [containers, recording] = await Promise.all([
    fetchTopContainers(5),
    fetchRecordingCapacity(hosts),
  ]);

  return NextResponse.json({
    data: { hosts, containers, recording, timestamp: new Date().toISOString() },
  });
});
