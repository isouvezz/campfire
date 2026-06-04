/**
 * STT 자동 증설 순수 계산 (docs/superpowers/specs/2026-06-04-stt-vosk-autoscale-design.md § 6).
 *
 * Redis/시간 의존 없음 — 입력→출력 결정적. Redis 연동은 stt-pool.computeScaleTarget()이 담당.
 */

export interface DesiredCountParams {
  /** 현재 활성 강의(슬롯) 수 — 풀 전체 합. */
  activeClasses: number;
  /** S — 컨테이너당 슬롯. */
  slotsPerContainer: number;
  /** M — 호스트당 최대 컨테이너. */
  maxContainers: number;
  /** 웜 스페어 슬롯. */
  warmSpareSlots: number;
}

/** 희망 컨테이너 수 = clamp(ceil((active + spare)/S), 1, M). */
export function computeDesiredCount(p: DesiredCountParams): number {
  const denom = Math.max(1, p.slotsPerContainer);
  const raw = Math.ceil((p.activeClasses + p.warmSpareSlots) / denom);
  return Math.min(p.maxContainers, Math.max(1, raw));
}

export interface ScaleDownGuardParams {
  /** computeDesiredCount가 제안한 수. */
  proposedCount: number;
  /** 현재 가동 중인 컨테이너 수. */
  currentRunningCount: number;
  /** 활성 슬롯이 1개 이상인(=비어있지 않은) 컨테이너 수. */
  busyContainerCount: number;
  /** 마지막 running 집합 변경 후 경과(ms). */
  msSinceLastChange: number;
  /** 쿨다운(ms). */
  cooldownMs: number;
}

/**
 * 스케일다운 안전 가드.
 * - 스케일업(proposed >= current): 즉시 허용.
 * - 스케일다운: 쿨다운 경과 시에만, 한 틱에 1대씩, busy 컨테이너 수 미만 금지, 최소 1대.
 */
export function applyScaleDownGuard(p: ScaleDownGuardParams): number {
  const floor = Math.max(1, p.busyContainerCount);
  if (p.proposedCount >= p.currentRunningCount) {
    return Math.max(floor, p.proposedCount);
  }
  if (p.msSinceLastChange < p.cooldownMs) {
    return p.currentRunningCount; // 쿨다운 미경과 — 감축 보류
  }
  return Math.max(floor, p.proposedCount, p.currentRunningCount - 1);
}
