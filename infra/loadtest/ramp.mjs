#!/usr/bin/env node
// 음성채널 램프업 부하 드라이버.
// 5명 비디오 음성방을 봇 agent에 점진 분배. 서버 죽음은 어드민 /server-health 그라파나로 관찰.
// 사용법: node infra/loadtest/ramp.mjs [--dry-run] [--max-people 400] ...
import { planStep, channelLoad, parseArgs } from './lib/ramp-plan.mjs';

const DEFAULTS = {
  peoplePerChannel: 5, video: true, coarseStep: 25, fineStep: 5,
  coarseUntil: 200, maxPeople: 400, stepInterval: 30, durationSec: 2400,
  usePrivateIp: false, dryRun: false,
};

/** planStep을 반복해 전체 스케줄을 배열로 만든다(순수 — dry-run/검증 공용). */
function buildSchedule(cfg) {
  const steps = [];
  let total = 0;
  let guard = 0;
  while (guard++ < 100000) {
    const { stepPeople, channelsToAdd } = planStep(total, cfg);
    if (channelsToAdd === 0) break;
    total += stepPeople;
    steps.push({ step: steps.length + 1, stepPeople, channelsToAdd, totalPeople: total });
  }
  return steps;
}

function printDryRun(cfg) {
  const load = channelLoad(cfg.peoplePerChannel);
  console.log(`[dry-run] 채널당 ${cfg.peoplePerChannel}명(부하 ${load}/방), 상한 ${cfg.maxPeople}명`);
  console.log(`[dry-run] 거친 +${cfg.coarseStep}명(<${cfg.coarseUntil}명) → 정밀 +${cfg.fineStep}명`);
  for (const s of buildSchedule(cfg)) {
    console.log(
      `  step ${String(s.step).padStart(3)}: +${s.stepPeople}명(${s.channelsToAdd}방) → 누적 ${s.totalPeople}명 / ${Math.round(s.totalPeople / cfg.peoplePerChannel)}방`,
    );
  }
}

async function main() {
  const cfg = parseArgs(process.argv.slice(2), DEFAULTS);
  if (cfg.dryRun) {
    printDryRun(cfg);
    return;
  }
  console.error('실제 실행은 Task 5에서 구현됩니다.');
  process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });

export { buildSchedule };
