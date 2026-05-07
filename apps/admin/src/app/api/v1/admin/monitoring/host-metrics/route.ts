import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

/**
 * 호스트 + 컨테이너 metric — Prometheus query 후 가공.
 *
 * ⚠ 단일 호스트 전용 (ADR-007 Phase 0). query에 instance 라벨 필터 없이
 * firstValue()로 첫 결과만 사용하므로, Phase 1(egress 호스트 분리) 진입 시점에
 * 멀티 호스트 확장 필요 — RUNBOOK_EGRESS_SCALING §2-7 / ADR-007 Action Items 참조.
 *
 * 데이터 소스:
 * - node-exporter (PR A): node_load1, node_memory_*, node_filesystem_*, node_cpu_seconds_total
 * - cadvisor (PR A): container_cpu_usage_seconds_total, container_memory_working_set_bytes
 * - DB Recording: 진행 중 녹화 수 (capacity 게이지용)
 *
 * 본 incident(2026-05-07 cls-backend-5)처럼 호스트 CPU 과부하를 admin에서
 * 조기 발견할 수 있도록 load avg를 핵심 지표로 노출.
 */

// 운영 prometheus는 --web.external-url=/prometheus/로 path prefix 강제. 직접 /api/v1/query는 404.
// 환경변수로 override 가능 (dev에서는 별 prometheus 띄우면 PROMETHEUS_URL=http://localhost:9090).
const PROMETHEUS_URL = process.env['PROMETHEUS_URL'] ?? 'http://prometheus:9090/prometheus';
// 단일 호스트 capacity — ADR-007 Phase 0 기준. Phase 1 진입 시 업데이트.
const RECORDING_CAPACITY_PER_HOST = 2;

interface HostMetrics {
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
}

async function promQuery(query: string): Promise<unknown[]> {
  try {
    const res = await fetch(`${PROMETHEUS_URL}/api/v1/query?query=${encodeURIComponent(query)}`);
    if (!res.ok) return [];
    const json = await res.json() as { data?: { result?: unknown[] } };
    return json.data?.result ?? [];
  } catch {
    return [];
  }
}

function firstValue(result: unknown[]): number | null {
  if (!result.length) return null;
  const r = result[0] as { value?: [number, string] };
  if (!r.value) return null;
  const n = parseFloat(r.value[1]);
  return Number.isFinite(n) ? n : null;
}

async function fetchHostMetrics(): Promise<HostMetrics> {
  // 병렬 query
  const [load1, load5, load15, cpuIdle, memAvail, memTotal, fsAvail, fsSize] = await Promise.all([
    promQuery('node_load1'),
    promQuery('node_load5'),
    promQuery('node_load15'),
    // idle ratio 5분 평균을 100에서 빼 사용률
    promQuery('100 - (avg by (instance)(rate(node_cpu_seconds_total{mode="idle"}[5m])) * 100)'),
    promQuery('node_memory_MemAvailable_bytes'),
    promQuery('node_memory_MemTotal_bytes'),
    // 호스트 루트 ext4 (node-exporter는 컨테이너 안에서 /rootfs로 보지만 metric에는 호스트 mountpoint '/'로 노출)
    promQuery('node_filesystem_avail_bytes{mountpoint="/",fstype="ext4"}'),
    promQuery('node_filesystem_size_bytes{mountpoint="/",fstype="ext4"}'),
  ]);

  const memAvailBytes = firstValue(memAvail);
  const memTotalBytes = firstValue(memTotal);
  const memUsedBytes = (memAvailBytes !== null && memTotalBytes !== null)
    ? memTotalBytes - memAvailBytes
    : null;
  const memPercent = (memUsedBytes !== null && memTotalBytes && memTotalBytes > 0)
    ? Math.round((memUsedBytes / memTotalBytes) * 100)
    : null;

  const fsAvailBytes = firstValue(fsAvail);
  const fsSizeBytes = firstValue(fsSize);
  const diskUsedBytes = (fsAvailBytes !== null && fsSizeBytes !== null)
    ? fsSizeBytes - fsAvailBytes
    : null;
  const diskPercent = (diskUsedBytes !== null && fsSizeBytes && fsSizeBytes > 0)
    ? Math.round((diskUsedBytes / fsSizeBytes) * 100)
    : null;

  return {
    load1: firstValue(load1),
    load5: firstValue(load5),
    load15: firstValue(load15),
    cpuPercent: firstValue(cpuIdle),
    memUsedBytes,
    memTotalBytes,
    memPercent,
    diskUsedBytes,
    diskTotalBytes: fsSizeBytes,
    diskPercent,
  };
}

async function fetchTopContainers(limit = 5): Promise<ContainerMetric[]> {
  // cadvisor container CPU rate 5분 — name label로 그룹
  const cpu = await promQuery('topk(10, sum by (name)(rate(container_cpu_usage_seconds_total{name!=""}[5m])) * 100)');
  const mem = await promQuery('sum by (name)(container_memory_working_set_bytes{name!=""})');

  const memMap = new Map<string, number>();
  for (const r of mem) {
    const row = r as { metric?: { name?: string }; value?: [number, string] };
    if (row.metric?.name && row.value) {
      memMap.set(row.metric.name, parseFloat(row.value[1]));
    }
  }

  const items: ContainerMetric[] = [];
  for (const r of cpu) {
    const row = r as { metric?: { name?: string }; value?: [number, string] };
    if (!row.metric?.name || !row.value) continue;
    items.push({
      name: row.metric.name,
      cpuPercent: parseFloat(row.value[1]),
      memBytes: memMap.get(row.metric.name) ?? 0,
    });
  }
  items.sort((a, b) => b.cpuPercent - a.cpuPercent);
  return items.slice(0, limit);
}

async function fetchRecordingCapacity(): Promise<RecordingCapacity> {
  const active = await prisma.recording.count({
    where: { status: { in: ['STARTING', 'ACTIVE', 'ENDING'] } },
  });
  return {
    active,
    capacity: RECORDING_CAPACITY_PER_HOST,
    utilizationPct: Math.round((active / RECORDING_CAPACITY_PER_HOST) * 100),
  };
}

export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const [host, containers, recording] = await Promise.all([
    fetchHostMetrics(),
    fetchTopContainers(5),
    fetchRecordingCapacity(),
  ]);

  return NextResponse.json({
    data: { host, containers, recording, timestamp: new Date().toISOString() },
  });
});
