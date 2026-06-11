// Shared formatters and threshold helpers for monitoring page.
// Extracted to reduce duplication between HostCard, container list, and capacity bars.

export function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
}

// load avg color: thresholds scale with vCPU count (load > cpus*1.5 = critical, > cpus*0.8 = warn).
export function loadColor(load: number | null, cpus: number = 2): string {
  if (load === null) return 'text-zinc-400';
  if (load > cpus * 1.5) return 'text-red-400';
  if (load > cpus * 0.8) return 'text-yellow-400';
  return 'text-green-400';
}

// generic percent color: 70/85 thresholds for CPU/mem/disk utilization.
export function pctColor(pct: number | null): string {
  if (pct === null) return 'text-zinc-400';
  if (pct >= 85) return 'text-red-400';
  if (pct >= 70) return 'text-yellow-400';
  return 'text-green-400';
}

// recording capacity color pair (bg / text): saturates at 100% (capacity full → red).
export function recCapacityClasses(pct: number): { bg: string; text: string } {
  if (pct >= 100) return { bg: 'bg-red-500', text: 'text-red-400' };
  if (pct >= 70) return { bg: 'bg-yellow-500', text: 'text-yellow-400' };
  return { bg: 'bg-green-500', text: 'text-green-400' };
}

export type HealthStatusKind = 'healthy' | 'degraded' | 'down';

export interface HealthStatusPalette {
  bg: string;
  border: string;
  text: string;
  dot: string;
}

export const STATUS_PALETTES: Record<HealthStatusKind, HealthStatusPalette> = {
  healthy: { bg: 'bg-green-500/10', border: 'border-green-500/20', text: 'text-green-400', dot: 'bg-green-400' },
  degraded: { bg: 'bg-yellow-500/10', border: 'border-yellow-500/20', text: 'text-yellow-400', dot: 'bg-yellow-400' },
  down: { bg: 'bg-red-500/10', border: 'border-red-500/20', text: 'text-red-400', dot: 'bg-red-400' },
};

export const STATUS_LABELS_KO: Record<HealthStatusKind, string> = {
  healthy: '정상',
  degraded: '부분 장애',
  down: '중단',
};

// Health-check 결과를 카드 표시 상태로 매핑. undefined 또는 알 수 없는 status는 'down'으로 fallback —
// 응답 누락 시에도 사용자에게 "정상"으로 잘못 보이지 않도록 보수적으로 처리.
export function mapHealthStatus(c?: { status?: string } | null): HealthStatusKind {
  if (!c) return 'down';
  if (c.status === 'ok') return 'healthy';
  if (c.status === 'degraded') return 'degraded';
  return 'down';
}

export function getStatusPalette(status: string): HealthStatusPalette {
  return STATUS_PALETTES[status as HealthStatusKind] ?? STATUS_PALETTES.down;
}

export function getStatusLabel(status: string): string {
  return STATUS_LABELS_KO[status as HealthStatusKind] ?? status;
}

// CapacityBar (전체 클러스터 동접/최대) 색상: 60/80 임계 — recCapacity와 다름.
// recCapacity는 녹화 슬롯(70/100), cluster capacity는 사람 동접(여유 더 많이 둠).
export interface ClusterCapacityClasses {
  bg: string;
  text: string;
}

export function clusterCapacityClasses(pct: number): ClusterCapacityClasses {
  if (pct < 60) return { bg: 'bg-green-500', text: 'text-green-400' };
  if (pct < 80) return { bg: 'bg-yellow-500', text: 'text-yellow-400' };
  return { bg: 'bg-red-500', text: 'text-red-400' };
}

// host role별 vCPU 수 — load avg 임계 산출에 사용.
// main: web/postgres/redis 합쳐 2 vCPU. egress: 24코어 머신. livekit: SFU 16코어.
// stt: stt(daglo-vosk) 호스트 — 소형 VM이라 보수적으로 2 vCPU.
// 알 수 없는 role은 default 2 vCPU로 보수적으로 추정.
export const ROLE_OCPUS: Record<string, number> = { main: 2, egress: 24, livekit: 16, stt: 2 };

export const ROLE_LABEL: Record<string, string> = {
  main: '메인 (web/postgres/redis)',
  egress: '녹화 (egress)',
  livekit: '화상 (SFU)',
  stt: 'stt(daglo-vosk)',
  unknown: '미분류',
};

const ROLE_BADGE_UNKNOWN = 'bg-zinc-500/15 text-zinc-300 border-zinc-500/30';

export const ROLE_BADGE_COLOR: Record<string, string> = {
  main: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
  egress: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
  livekit: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  stt: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
  unknown: ROLE_BADGE_UNKNOWN,
};

export function getRoleOcpus(role: string): number {
  return ROLE_OCPUS[role] ?? 2;
}

export function getRoleLabel(role: string): string {
  return ROLE_LABEL[role] ?? role;
}

export function getRoleBadgeClass(role: string): string {
  return ROLE_BADGE_COLOR[role] ?? ROLE_BADGE_UNKNOWN;
}

// host load15가 cpus*1.5를 넘으면 과부하. null이면 false (데이터 없음 → 경고 표시 X).
export function isLoadCritical(load15: number | null, cpus: number): boolean {
  return load15 !== null && load15 > cpus * 1.5;
}

// LiveKit NodeCard 컨테이너 색상 — status=ok이면 기본 zinc, 아니면 red 톤.
export interface NodeCardClasses {
  border: string;
  bg: string;
  dot: string;
}

export function nodeCardClasses(isOk: boolean): NodeCardClasses {
  if (isOk) {
    return {
      border: 'border-zinc-800',
      bg: 'bg-[#2c2e35]',
      dot: 'bg-green-400',
    };
  }
  return {
    border: 'border-red-800/50',
    bg: 'bg-red-950/20',
    dot: 'bg-red-400',
  };
}

// load avg 표기 — 소수점 2자리 (1분/5분/15분 cell 공통). null이면 em-dash.
export function formatLoadAvg(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  return val.toFixed(2);
}

// LiveKit 클러스터 상태 카드의 detail 라인 (예: "3/4 노드 정상").
// cluster stats가 없으면 undefined로 — HealthCard detail prop이 falsy일 때 라인을 숨기도록.
export function formatLivekitClusterDetail(
  cluster?: { upNodes: number; totalNodes: number } | null,
): string | undefined {
  if (!cluster) return undefined;
  return `${cluster.upNodes}/${cluster.totalNodes} 노드 정상`;
}

// "마지막 확인" 시각 — ko-KR locale (오전/오후 12시간제). Date 객체 가정.
export function formatLastCheckedKR(date: Date): string {
  return date.toLocaleTimeString('ko-KR');
}

// 진행 중 자동 녹화 비율 표기 — "active / capacity" 슬래시 구분.
// 정수만 받음 (RecordingCapacity DTO에서 active/capacity는 항상 number).
export function formatRecCapacityRatio(active: number, capacity: number): string {
  return `${active} / ${capacity}`;
}

// HostCard CPU/Mem/Disk 퍼센트 표기 — null이면 em-dash, 아니면 "N%".
// decimals 인자가 명시되면 toFixed로 자릿수 고정 (cpu는 float이라 toFixed(0)으로 round).
// 생략 시 raw 값 그대로 (mem/disk는 서버에서 이미 정수 반올림되어 옴).
export function formatHostPercent(pct: number | null, decimals?: number): string {
  if (pct === null || !Number.isFinite(pct)) return '—';
  if (decimals !== undefined) return `${pct.toFixed(decimals)}%`;
  return `${pct}%`;
}

// HealthCard "detail" 라인 latency 표기 — postgres/redis check의 latencyMs를 "Nms"로 포맷.
// 0ms도 표시(latencyMs ? ... 패턴은 0을 숨겨 응답이 빠른 경우 정보가 사라짐). null/undefined만 hide.
// 음수는 무효한 측정값 → undefined. 비정수(소수점 latency)는 그대로 toString — 서버는 정수로 보냄.
export function formatLatencyDetail(latencyMs?: number | null): string | undefined {
  if (latencyMs === undefined || latencyMs === null) return undefined;
  if (!Number.isFinite(latencyMs) || latencyMs < 0) return undefined;
  return `${latencyMs}ms`;
}

// 진행 막대(클러스터 capacity, 녹화 capacity) width style 값 — "N%" 문자열, 100% cap.
// 음수/NaN은 0% (CSS width 음수 방지). pct=100을 넘으면 100% (막대가 컨테이너를 벗어나지 않도록).
// "N%" 문자열만 반환 — style={{width: capacityBarWidth(pct)}} 형태로 직접 사용.
export function capacityBarWidth(pct: number | null | undefined): string {
  if (pct === undefined || pct === null || !Number.isFinite(pct) || pct < 0) return '0%';
  return `${Math.min(pct, 100)}%`;
}

// egress 호스트 1대당 동시 실행 가능 녹화 건수. LiveKit egress process 한 대가 8개 방까지 병렬 녹화 가능.
// HostsOverview 안내 라인의 magic constant — server side에서도 capacity = egressHostCount * 8 식으로 산정.
export const EGRESS_CONCURRENCY_PER_HOST = 8;

// 녹화 capacity 초과 시 큐 대기 후 timeout 분. 자동 녹화 워커가 5분 동안 capacity 자리가 안 나면 status=FAILED.
export const REC_CAPACITY_QUEUE_TIMEOUT_MIN = 5;

// "egress 호스트 {n}대 × 8건 = capacity {cap}건. 초과 시 큐 대기 후 5분 timeout → status=FAILED." 안내 텍스트.
// EGRESS_CONCURRENCY_PER_HOST/REC_CAPACITY_QUEUE_TIMEOUT_MIN 상수 단일 source — 정책 변경 시 한 곳에서.
export function formatRecCapacityHelpText(input: { egressHostCount: number; capacity: number }): string {
  return `egress 호스트 ${input.egressHostCount}대 × ${EGRESS_CONCURRENCY_PER_HOST}건 = capacity ${input.capacity}건. 초과 시 큐 대기 후 ${REC_CAPACITY_QUEUE_TIMEOUT_MIN}분 timeout → status=FAILED.`;
}

// HostCard load avg 그리드 cell 데이터 — 1분/5분/15분 라벨 + 값 페어.
// HostInfo의 load1/load5/load15 평탄화. 라벨은 한국어 고정(서버 명세상 변경 없음).
export interface LoadAvgCell {
  label: string;
  val: number | null;
}

export function getLoadAvgCells(host: { load1: number | null; load5: number | null; load15: number | null }): LoadAvgCell[] {
  return [
    { label: '1분', val: host.load1 },
    { label: '5분', val: host.load5 },
    { label: '15분', val: host.load15 },
  ];
}

// HostCard load avg 안내 라인의 임계 라벨 — page.tsx의 인라인 템플릿 리터럴 단일 source.
// cpus 기준 3개 band 텍스트(정상/주의/과부하)를 동시 반환해 JSX에서 span별로 색상만 입히면 됨.
// `cpus * 1.5`는 isLoadCritical과 동일 임계 — 양쪽이 어긋나지 않도록 한 helper에서 산출.
export interface LoadAvgThresholdLabels {
  prefix: string;
  normal: string;
  warn: string;
  critical: string;
}

export function getLoadAvgThresholdLabels(cpus: number): LoadAvgThresholdLabels {
  const critical = cpus * 1.5;
  return {
    prefix: `${cpus} vCPU 기준`,
    normal: `${cpus} 미만 정상`,
    warn: `${cpus}~${critical} 주의`,
    critical: `${critical} 초과 과부하`,
  };
}

// HostsOverview 헤더의 "N개 호스트" 카운트 라벨 — 0/1/many 동일 표기.
// 한국어는 단복수 변화 없음 → 단순 템플릿. count는 음수 가정 X (서버 응답).
export function formatHostsCountLabel(count: number): string {
  return `${count}개 호스트`;
}

// 전체 상태 카드의 status 매핑 — health.healthy(boolean)를 'healthy'/'degraded'로.
// down 케이스는 별도 (응답 자체가 없을 때 mapHealthStatus에서 처리). 여기는 응답이 있되
// 일부 check가 실패한 partial 장애 상태(degraded)와 모두 ok(healthy)만 구분.
export function mapOverallHealthStatus(healthy: boolean): 'healthy' | 'degraded' {
  return healthy ? 'healthy' : 'degraded';
}

// 새로고침 버튼 아이콘의 spin 클래스 — isLoading=true일 때만 animate-spin.
// truthy 검사가 아니라 strict boolean — 다른 곳에서 string state를 잘못 넘겨도 spin이 돌지 않도록.
export function getRefreshIconClass(isLoading: boolean): string {
  return isLoading ? 'animate-spin' : '';
}
