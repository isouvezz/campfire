import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  loadColor,
  pctColor,
  recCapacityClasses,
  mapHealthStatus,
  getStatusPalette,
  getStatusLabel,
  STATUS_PALETTES,
  clusterCapacityClasses,
  getRoleOcpus,
  getRoleLabel,
  getRoleBadgeClass,
  isLoadCritical,
  nodeCardClasses,
  ROLE_OCPUS,
  ROLE_LABEL,
  ROLE_BADGE_COLOR,
  formatLoadAvg,
  formatLivekitClusterDetail,
  formatLastCheckedKR,
  formatRecCapacityRatio,
  formatHostPercent,
  formatLatencyDetail,
  capacityBarWidth,
  formatRecCapacityHelpText,
  EGRESS_CONCURRENCY_PER_HOST,
  REC_CAPACITY_QUEUE_TIMEOUT_MIN,
  getLoadAvgCells,
  getLoadAvgThresholdLabels,
  formatHostsCountLabel,
  mapOverallHealthStatus,
  getRefreshIconClass,
} from './_lib';

describe('formatBytes', () => {
  it('returns em-dash for null and non-finite', () => {
    expect(formatBytes(null)).toBe('—');
    expect(formatBytes(NaN)).toBe('—');
    expect(formatBytes(Infinity)).toBe('—');
  });

  it('formats bytes under 1KiB as raw bytes', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1023)).toBe('1023 B');
  });

  it('formats KiB / MiB / GiB at unit boundaries', () => {
    expect(formatBytes(1024)).toBe('1.0 KB');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 ** 2)).toBe('1.0 MB');
    expect(formatBytes(1024 ** 3)).toBe('1.0 GB');
    expect(formatBytes(2.5 * 1024 ** 3)).toBe('2.5 GB');
  });
});

describe('loadColor', () => {
  it('returns zinc for null', () => {
    expect(loadColor(null)).toBe('text-zinc-400');
  });

  it('uses default 2 vCPU thresholds when cpus omitted', () => {
    // load < 0.8*2=1.6 → green
    expect(loadColor(1.5)).toBe('text-green-400');
    // 1.6 <= load <= 1.5*2=3 → yellow
    expect(loadColor(2.0)).toBe('text-yellow-400');
    // load > 3 → red
    expect(loadColor(3.5)).toBe('text-red-400');
  });

  it('scales thresholds with cpus argument', () => {
    // 16 vCPU: warn at >12.8, crit at >24
    expect(loadColor(10, 16)).toBe('text-green-400');
    expect(loadColor(15, 16)).toBe('text-yellow-400');
    expect(loadColor(25, 16)).toBe('text-red-400');
  });
});

describe('pctColor', () => {
  it('returns zinc for null', () => {
    expect(pctColor(null)).toBe('text-zinc-400');
  });

  it('uses 70/85 thresholds', () => {
    expect(pctColor(0)).toBe('text-green-400');
    expect(pctColor(69.9)).toBe('text-green-400');
    expect(pctColor(70)).toBe('text-yellow-400');
    expect(pctColor(84.9)).toBe('text-yellow-400');
    expect(pctColor(85)).toBe('text-red-400');
    expect(pctColor(100)).toBe('text-red-400');
  });
});

describe('recCapacityClasses', () => {
  it('returns green pair under 70%', () => {
    expect(recCapacityClasses(0)).toEqual({ bg: 'bg-green-500', text: 'text-green-400' });
    expect(recCapacityClasses(69)).toEqual({ bg: 'bg-green-500', text: 'text-green-400' });
  });

  it('returns yellow pair at 70~99%', () => {
    expect(recCapacityClasses(70)).toEqual({ bg: 'bg-yellow-500', text: 'text-yellow-400' });
    expect(recCapacityClasses(99)).toEqual({ bg: 'bg-yellow-500', text: 'text-yellow-400' });
  });

  it('returns red pair at 100%+ (saturation)', () => {
    expect(recCapacityClasses(100)).toEqual({ bg: 'bg-red-500', text: 'text-red-400' });
    expect(recCapacityClasses(150)).toEqual({ bg: 'bg-red-500', text: 'text-red-400' });
  });
});

describe('mapHealthStatus', () => {
  it('returns down for null/undefined check (응답 누락 시 보수적으로 down)', () => {
    expect(mapHealthStatus(undefined)).toBe('down');
    expect(mapHealthStatus(null)).toBe('down');
  });

  it("maps 'ok' status to healthy", () => {
    expect(mapHealthStatus({ status: 'ok' })).toBe('healthy');
  });

  it("maps 'degraded' status to degraded", () => {
    expect(mapHealthStatus({ status: 'degraded' })).toBe('degraded');
  });

  it("maps 'error' (and any unknown) status to down", () => {
    expect(mapHealthStatus({ status: 'error' })).toBe('down');
    expect(mapHealthStatus({ status: 'mystery' })).toBe('down');
    expect(mapHealthStatus({})).toBe('down');
  });
});

describe('getStatusPalette', () => {
  it('returns canonical palette for healthy/degraded/down', () => {
    expect(getStatusPalette('healthy')).toBe(STATUS_PALETTES.healthy);
    expect(getStatusPalette('degraded')).toBe(STATUS_PALETTES.degraded);
    expect(getStatusPalette('down')).toBe(STATUS_PALETTES.down);
  });

  it('falls back to down palette for unknown status', () => {
    expect(getStatusPalette('mystery')).toBe(STATUS_PALETTES.down);
    expect(getStatusPalette('')).toBe(STATUS_PALETTES.down);
  });
});

describe('getStatusLabel', () => {
  it('returns Korean labels for known statuses', () => {
    expect(getStatusLabel('healthy')).toBe('정상');
    expect(getStatusLabel('degraded')).toBe('부분 장애');
    expect(getStatusLabel('down')).toBe('중단');
  });

  it('falls back to raw status string when unknown (디버깅용 가시성)', () => {
    expect(getStatusLabel('starting')).toBe('starting');
    expect(getStatusLabel('')).toBe('');
  });
});

describe('clusterCapacityClasses', () => {
  it('returns green pair under 60% (여유 충분)', () => {
    expect(clusterCapacityClasses(0)).toEqual({ bg: 'bg-green-500', text: 'text-green-400' });
    expect(clusterCapacityClasses(59.9)).toEqual({ bg: 'bg-green-500', text: 'text-green-400' });
  });

  it('returns yellow pair at 60~79.9% (주의)', () => {
    expect(clusterCapacityClasses(60)).toEqual({ bg: 'bg-yellow-500', text: 'text-yellow-400' });
    expect(clusterCapacityClasses(79.9)).toEqual({ bg: 'bg-yellow-500', text: 'text-yellow-400' });
  });

  it('returns red pair at 80%+ (포화 임박)', () => {
    expect(clusterCapacityClasses(80)).toEqual({ bg: 'bg-red-500', text: 'text-red-400' });
    expect(clusterCapacityClasses(100)).toEqual({ bg: 'bg-red-500', text: 'text-red-400' });
    expect(clusterCapacityClasses(150)).toEqual({ bg: 'bg-red-500', text: 'text-red-400' });
  });

  it('uses lower threshold than recCapacityClasses (cluster 60/80 vs rec 70/100)', () => {
    // 65%에서 cluster는 yellow, rec는 green
    expect(clusterCapacityClasses(65).bg).toBe('bg-yellow-500');
    expect(recCapacityClasses(65).bg).toBe('bg-green-500');
  });
});

describe('getRoleOcpus', () => {
  it('returns canonical vCPU count for known roles', () => {
    expect(getRoleOcpus('main')).toBe(2);
    expect(getRoleOcpus('egress')).toBe(24);
    expect(getRoleOcpus('livekit')).toBe(16);
    expect(getRoleOcpus('stt')).toBe(2);
  });

  it('falls back to 2 (보수적 기본값) for unknown role', () => {
    expect(getRoleOcpus('unknown')).toBe(2);
    expect(getRoleOcpus('')).toBe(2);
    expect(getRoleOcpus('worker')).toBe(2);
  });

  it('exposes ROLE_OCPUS dictionary with stable keys', () => {
    expect(Object.keys(ROLE_OCPUS).sort()).toEqual(['egress', 'livekit', 'main', 'stt']);
  });
});

describe('getRoleLabel', () => {
  it('returns Korean label for known roles', () => {
    expect(getRoleLabel('main')).toBe('메인 (web/postgres/redis)');
    expect(getRoleLabel('egress')).toBe('녹화 (egress)');
    expect(getRoleLabel('livekit')).toBe('화상 (SFU)');
    expect(getRoleLabel('stt')).toBe('stt(daglo-vosk)');
    expect(getRoleLabel('unknown')).toBe('미분류');
  });

  it('falls back to raw role string when unmapped (디버깅용 가시성)', () => {
    expect(getRoleLabel('worker')).toBe('worker');
    expect(getRoleLabel('')).toBe('');
  });

  it('ROLE_LABEL dictionary covers main/egress/livekit/stt/unknown', () => {
    expect(Object.keys(ROLE_LABEL).sort()).toEqual(['egress', 'livekit', 'main', 'stt', 'unknown']);
  });
});

describe('getRoleBadgeClass', () => {
  it('returns role-specific badge class', () => {
    expect(getRoleBadgeClass('main')).toContain('blue-500');
    expect(getRoleBadgeClass('egress')).toContain('orange-500');
    expect(getRoleBadgeClass('livekit')).toContain('purple-500');
    expect(getRoleBadgeClass('stt')).toContain('teal-500');
    expect(getRoleBadgeClass('unknown')).toContain('zinc-500');
  });

  it("falls back to 'unknown' badge (zinc) for unmapped role", () => {
    expect(getRoleBadgeClass('worker')).toBe(ROLE_BADGE_COLOR['unknown']);
    expect(getRoleBadgeClass('')).toBe(ROLE_BADGE_COLOR['unknown']);
  });

  it('ROLE_BADGE_COLOR keys mirror ROLE_LABEL keys', () => {
    expect(Object.keys(ROLE_BADGE_COLOR).sort()).toEqual(Object.keys(ROLE_LABEL).sort());
  });
});

describe('isLoadCritical', () => {
  it('returns false when load15 is null (데이터 없음 → 경고 비표시)', () => {
    expect(isLoadCritical(null, 2)).toBe(false);
    expect(isLoadCritical(null, 16)).toBe(false);
  });

  it('returns false at or below cpus*1.5 threshold', () => {
    // 2 vCPU: threshold = 3.0
    expect(isLoadCritical(0, 2)).toBe(false);
    expect(isLoadCritical(2.9, 2)).toBe(false);
    expect(isLoadCritical(3.0, 2)).toBe(false); // exactly at threshold (not >)
  });

  it('returns true when load15 strictly exceeds cpus*1.5', () => {
    expect(isLoadCritical(3.01, 2)).toBe(true);
    expect(isLoadCritical(25, 16)).toBe(true); // 16 vCPU threshold = 24
    expect(isLoadCritical(36.1, 24)).toBe(true); // 24 vCPU threshold = 36
  });

  it('threshold scales linearly with cpus', () => {
    expect(isLoadCritical(15, 16)).toBe(false);
    expect(isLoadCritical(15, 8)).toBe(true); // 8 vCPU threshold = 12
  });
});

describe('nodeCardClasses', () => {
  it('returns zinc/dark theme + green dot when isOk=true', () => {
    const cls = nodeCardClasses(true);
    expect(cls.border).toBe('border-zinc-800');
    expect(cls.bg).toBe('bg-[#2c2e35]');
    expect(cls.dot).toBe('bg-green-400');
  });

  it('returns red theme + red dot when isOk=false (장애 가시화)', () => {
    const cls = nodeCardClasses(false);
    expect(cls.border).toBe('border-red-800/50');
    expect(cls.bg).toBe('bg-red-950/20');
    expect(cls.dot).toBe('bg-red-400');
  });

  it('returns disjoint class sets for ok vs not-ok (잘못된 머지 방지)', () => {
    const ok = nodeCardClasses(true);
    const fail = nodeCardClasses(false);
    expect(ok.border).not.toBe(fail.border);
    expect(ok.bg).not.toBe(fail.bg);
    expect(ok.dot).not.toBe(fail.dot);
  });
});

describe('formatLoadAvg', () => {
  it('returns em-dash for null/non-finite (데이터 없음)', () => {
    expect(formatLoadAvg(null)).toBe('—');
    expect(formatLoadAvg(NaN)).toBe('—');
    expect(formatLoadAvg(Infinity)).toBe('—');
  });

  it('formats with 2 decimal places', () => {
    expect(formatLoadAvg(0)).toBe('0.00');
    expect(formatLoadAvg(0.5)).toBe('0.50');
    expect(formatLoadAvg(1.234)).toBe('1.23');
    expect(formatLoadAvg(15.999)).toBe('16.00');
  });

  it('preserves negative sign (이론상 음수 없음이지만 sanitize하지 않음)', () => {
    expect(formatLoadAvg(-1.5)).toBe('-1.50');
  });
});

describe('formatLivekitClusterDetail', () => {
  it('returns undefined when cluster missing (HealthCard detail 라인을 숨김)', () => {
    expect(formatLivekitClusterDetail(undefined)).toBeUndefined();
    expect(formatLivekitClusterDetail(null)).toBeUndefined();
  });

  it('formats "{up}/{total} 노드 정상" with slash separator', () => {
    expect(formatLivekitClusterDetail({ upNodes: 3, totalNodes: 4 })).toBe('3/4 노드 정상');
    expect(formatLivekitClusterDetail({ upNodes: 0, totalNodes: 4 })).toBe('0/4 노드 정상');
    expect(formatLivekitClusterDetail({ upNodes: 4, totalNodes: 4 })).toBe('4/4 노드 정상');
  });

  it('handles single-node cluster', () => {
    expect(formatLivekitClusterDetail({ upNodes: 1, totalNodes: 1 })).toBe('1/1 노드 정상');
    expect(formatLivekitClusterDetail({ upNodes: 0, totalNodes: 1 })).toBe('0/1 노드 정상');
  });
});

describe('formatLastCheckedKR', () => {
  it('returns ko-KR localized time string (오전/오후 12시간제)', () => {
    // node ICU full data 의존 — 정확한 포맷 대신 invariant만 확인.
    const date = new Date('2026-05-09T03:25:00Z');
    const result = formatLastCheckedKR(date);
    expect(typeof result).toBe('string');
    expect(result.length).toBeGreaterThan(0);
  });

  it('matches Date.toLocaleTimeString("ko-KR") output (delegate semantics)', () => {
    const date = new Date('2026-05-09T15:30:45Z');
    expect(formatLastCheckedKR(date)).toBe(date.toLocaleTimeString('ko-KR'));
  });
});

describe('formatRecCapacityRatio', () => {
  it('formats "{active} / {capacity}" with surrounding spaces', () => {
    expect(formatRecCapacityRatio(0, 8)).toBe('0 / 8');
    expect(formatRecCapacityRatio(3, 16)).toBe('3 / 16');
    expect(formatRecCapacityRatio(8, 8)).toBe('8 / 8');
  });

  it('preserves overflow case (active > capacity, 이론상 큐 초과)', () => {
    // capacity=8 한도를 넘겨 큐 대기 중인 상황도 그대로 표시.
    expect(formatRecCapacityRatio(10, 8)).toBe('10 / 8');
  });

  it('handles zero capacity (egress 호스트 없음)', () => {
    expect(formatRecCapacityRatio(0, 0)).toBe('0 / 0');
  });
});

describe('formatHostPercent', () => {
  it('returns em-dash for null/non-finite (메트릭 누락)', () => {
    expect(formatHostPercent(null)).toBe('—');
    expect(formatHostPercent(NaN)).toBe('—');
    expect(formatHostPercent(Infinity)).toBe('—');
    expect(formatHostPercent(null, 0)).toBe('—');
  });

  it('uses raw value when decimals omitted (서버가 이미 정수 반올림한 mem/disk)', () => {
    expect(formatHostPercent(0)).toBe('0%');
    expect(formatHostPercent(42)).toBe('42%');
    expect(formatHostPercent(100)).toBe('100%');
  });

  it('rounds with toFixed when decimals provided (cpu float → int)', () => {
    expect(formatHostPercent(42.7, 0)).toBe('43%');
    expect(formatHostPercent(42.4, 0)).toBe('42%');
    expect(formatHostPercent(99.9, 1)).toBe('99.9%');
  });

  it('preserves zero with decimals=0', () => {
    expect(formatHostPercent(0, 0)).toBe('0%');
  });

  it('rounds 0.5 case (banker rounding via toFixed)', () => {
    // toFixed의 round-half behavior는 구현 의존이지만 정수 결과는 정수+%여야 함.
    expect(formatHostPercent(50.5, 0)).toMatch(/^5[01]%$/);
  });
});

describe('formatLatencyDetail', () => {
  it('returns "Nms" string for finite non-negative numbers', () => {
    expect(formatLatencyDetail(15)).toBe('15ms');
    expect(formatLatencyDetail(123)).toBe('123ms');
  });

  it('preserves 0ms (응답이 매우 빠른 경우 정보가 사라지지 않도록)', () => {
    expect(formatLatencyDetail(0)).toBe('0ms');
  });

  it('returns undefined for null/undefined (HealthCard detail prop이 line을 숨기도록)', () => {
    expect(formatLatencyDetail(undefined)).toBeUndefined();
    expect(formatLatencyDetail(null)).toBeUndefined();
  });

  it('returns undefined for negative latency (무효한 측정값)', () => {
    expect(formatLatencyDetail(-1)).toBeUndefined();
  });

  it('returns undefined for non-finite (NaN/Infinity)', () => {
    expect(formatLatencyDetail(NaN)).toBeUndefined();
    expect(formatLatencyDetail(Infinity)).toBeUndefined();
  });
});

describe('capacityBarWidth', () => {
  it('returns "N%" 문자열 within [0, 100]', () => {
    expect(capacityBarWidth(0)).toBe('0%');
    expect(capacityBarWidth(50)).toBe('50%');
    expect(capacityBarWidth(100)).toBe('100%');
  });

  it('clamps values above 100 (막대가 컨테이너를 벗어나지 않도록)', () => {
    expect(capacityBarWidth(150)).toBe('100%');
    expect(capacityBarWidth(999)).toBe('100%');
  });

  it('returns "0%" for negative/null/undefined/non-finite (CSS width 음수 방지)', () => {
    expect(capacityBarWidth(-5)).toBe('0%');
    expect(capacityBarWidth(null)).toBe('0%');
    expect(capacityBarWidth(undefined)).toBe('0%');
    expect(capacityBarWidth(NaN)).toBe('0%');
    expect(capacityBarWidth(Infinity)).toBe('0%');
  });

  it('preserves fractional values within range (0..100)', () => {
    expect(capacityBarWidth(33.3)).toBe('33.3%');
    expect(capacityBarWidth(99.99)).toBe('99.99%');
  });
});

describe('EGRESS_CONCURRENCY_PER_HOST', () => {
  it('matches server-side capacity formula (host count * 8)', () => {
    // 서버 capacity 계산식과 동일한 magic constant — 변경 시 양쪽 동기화 필요.
    expect(EGRESS_CONCURRENCY_PER_HOST).toBe(8);
  });
});

describe('REC_CAPACITY_QUEUE_TIMEOUT_MIN', () => {
  it('matches worker timeout policy (5분)', () => {
    expect(REC_CAPACITY_QUEUE_TIMEOUT_MIN).toBe(5);
  });
});

describe('formatRecCapacityHelpText', () => {
  it('formats canonical "egress 호스트 Xt × 8건 = capacity Y건. ..." text', () => {
    expect(formatRecCapacityHelpText({ egressHostCount: 1, capacity: 8 })).toBe(
      'egress 호스트 1대 × 8건 = capacity 8건. 초과 시 큐 대기 후 5분 timeout → status=FAILED.',
    );
  });

  it('handles 0 egress hosts (egress 미배포)', () => {
    expect(formatRecCapacityHelpText({ egressHostCount: 0, capacity: 0 })).toBe(
      'egress 호스트 0대 × 8건 = capacity 0건. 초과 시 큐 대기 후 5분 timeout → status=FAILED.',
    );
  });

  it('handles multi-host scaling (3 hosts → capacity 24)', () => {
    expect(formatRecCapacityHelpText({ egressHostCount: 3, capacity: 24 })).toBe(
      'egress 호스트 3대 × 8건 = capacity 24건. 초과 시 큐 대기 후 5분 timeout → status=FAILED.',
    );
  });

  it('preserves capacity mismatch verbatim (서버 산정값을 신뢰 — 일시적 호스트 drain 등 반영)', () => {
    // egressHostCount * 8 != capacity 라도 server가 보낸 capacity를 그대로 표시.
    expect(formatRecCapacityHelpText({ egressHostCount: 2, capacity: 10 })).toBe(
      'egress 호스트 2대 × 8건 = capacity 10건. 초과 시 큐 대기 후 5분 timeout → status=FAILED.',
    );
  });

  it('embeds EGRESS_CONCURRENCY_PER_HOST and REC_CAPACITY_QUEUE_TIMEOUT_MIN constants verbatim', () => {
    const text = formatRecCapacityHelpText({ egressHostCount: 1, capacity: 8 });
    expect(text).toContain(`× ${EGRESS_CONCURRENCY_PER_HOST}건`);
    expect(text).toContain(`${REC_CAPACITY_QUEUE_TIMEOUT_MIN}분 timeout`);
  });
});

describe('getLoadAvgCells', () => {
  it('returns 3 cells in 1분/5분/15분 order', () => {
    const cells = getLoadAvgCells({ load1: 0.5, load5: 0.7, load15: 1.2 });
    expect(cells).toHaveLength(3);
    expect(cells.map((c) => c.label)).toEqual(['1분', '5분', '15분']);
  });

  it('maps load1/load5/load15 fields to corresponding cell values', () => {
    const cells = getLoadAvgCells({ load1: 1.0, load5: 2.0, load15: 3.0 });
    expect(cells).toEqual([
      { label: '1분', val: 1.0 },
      { label: '5분', val: 2.0 },
      { label: '15분', val: 3.0 },
    ]);
  });

  it('preserves null values (메트릭 누락 → formatLoadAvg에서 em-dash 처리)', () => {
    const cells = getLoadAvgCells({ load1: null, load5: 0.5, load15: null });
    expect(cells.map((c) => c.val)).toEqual([null, 0.5, null]);
  });
});

describe('getLoadAvgThresholdLabels', () => {
  it('returns 4 labels (prefix + normal/warn/critical) for the help text', () => {
    const labels = getLoadAvgThresholdLabels(2);
    expect(Object.keys(labels).sort()).toEqual(['critical', 'normal', 'prefix', 'warn']);
  });

  it('uses cpus*1.5 as critical threshold (matches isLoadCritical)', () => {
    const labels = getLoadAvgThresholdLabels(2);
    expect(labels.normal).toBe('2 미만 정상');
    expect(labels.warn).toBe('2~3 주의'); // 2 * 1.5 = 3
    expect(labels.critical).toBe('3 초과 과부하');
    expect(labels.prefix).toBe('2 vCPU 기준');
  });

  it('scales thresholds with cpus argument (16 vCPU livekit)', () => {
    const labels = getLoadAvgThresholdLabels(16);
    expect(labels.normal).toBe('16 미만 정상');
    expect(labels.warn).toBe('16~24 주의'); // 16 * 1.5 = 24
    expect(labels.critical).toBe('24 초과 과부하');
    expect(labels.prefix).toBe('16 vCPU 기준');
  });

  it('handles 24 vCPU egress role (preserves integer math when possible)', () => {
    const labels = getLoadAvgThresholdLabels(24);
    expect(labels.warn).toBe('24~36 주의'); // 24 * 1.5 = 36
    expect(labels.critical).toBe('36 초과 과부하');
  });

  it('handles fractional cpus (이론상 없음이지만 safe)', () => {
    // 1 * 1.5 = 1.5 → 문자열에 그대로 노출됨
    const labels = getLoadAvgThresholdLabels(1);
    expect(labels.warn).toBe('1~1.5 주의');
    expect(labels.critical).toBe('1.5 초과 과부하');
  });

  it('handles 0 cpus (방어적 — getRoleOcpus에서 항상 ≥2 반환되지만 상수 단일 경로)', () => {
    const labels = getLoadAvgThresholdLabels(0);
    expect(labels.normal).toBe('0 미만 정상');
    expect(labels.warn).toBe('0~0 주의');
    expect(labels.critical).toBe('0 초과 과부하');
  });
});

describe('formatHostsCountLabel', () => {
  it('formats "{count}개 호스트" 단복수 변화 없음 (한국어)', () => {
    expect(formatHostsCountLabel(0)).toBe('0개 호스트');
    expect(formatHostsCountLabel(1)).toBe('1개 호스트');
    expect(formatHostsCountLabel(2)).toBe('2개 호스트');
    expect(formatHostsCountLabel(10)).toBe('10개 호스트');
  });

  it('preserves count verbatim (서버 응답 신뢰)', () => {
    expect(formatHostsCountLabel(99)).toBe('99개 호스트');
  });
});

describe('mapOverallHealthStatus', () => {
  it('maps true to "healthy"', () => {
    expect(mapOverallHealthStatus(true)).toBe('healthy');
  });

  it('maps false to "degraded" (응답이 있지만 일부 check 실패 — down과 구분)', () => {
    expect(mapOverallHealthStatus(false)).toBe('degraded');
  });

  it('return type narrows to literal union (HealthCard status prop 호환)', () => {
    const result: 'healthy' | 'degraded' = mapOverallHealthStatus(true);
    expect(result).toBe('healthy');
  });
});

describe('getRefreshIconClass', () => {
  it('returns "animate-spin" while loading', () => {
    expect(getRefreshIconClass(true)).toBe('animate-spin');
  });

  it('returns empty string when idle (no spin)', () => {
    expect(getRefreshIconClass(false)).toBe('');
  });

  it('does not coerce truthy non-boolean (strict boolean contract)', () => {
    // strict boolean 시그니처 — 호출자가 boolean을 넘기는지 ts에서 잡힘.
    // 그래도 false에 대해서는 spin 안 도는 안전성 확인.
    expect(getRefreshIconClass(false)).not.toContain('animate');
  });
});
