#!/usr/bin/env node
// 음성채널 램프업 부하 드라이버.
// 5명 비디오 음성방을 봇 agent에 점진 분배. 서버 죽음은 어드민 /server-health 그라파나로 관찰.
// 사용법: node infra/loadtest/ramp.mjs [--dry-run] [--max-people 400] ...
import { planStep, channelLoad, parseArgs, pickBot, lostJobs } from './lib/ramp-plan.mjs';
import { PrismaClient } from '@prisma/client';

const DEFAULTS = {
  peoplePerChannel: 5, video: true, coarseStep: 25, fineStep: 5,
  coarseUntil: 200, maxPeople: 400, stepInterval: 30, durationSec: 2400,
  usePrivateIp: false, dryRun: false,
};

const SECRET = process.env.LOADTEST_AGENT_SECRET;

/** 봇 host 결정: usePrivateIp면 privateIp(있을 때), 아니면 publicIp. */
function baseUrl(bot, usePrivateIp) {
  const host = usePrivateIp && bot.privateIp ? bot.privateIp : bot.publicIp;
  return `http://${host}:${bot.agentPort}`;
}

async function agentCall(bot, usePrivateIp, path, init) {
  const res = await fetch(`${baseUrl(bot, usePrivateIp)}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${SECRET}`, ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(5000),
  });
  const text = await res.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  return { ok: res.ok, status: res.status, body };
}

/** 봇 /status 조회. 실패 시 {online:false} 로 표기. */
async function getStatus(bot, usePrivateIp) {
  try {
    const r = await agentCall(bot, usePrivateIp, '/status');
    if (!r.ok || !r.body) return { ...bot, online: false, remainingCapacity: 0, runningJobs: [] };
    return { ...bot, online: true, remainingCapacity: r.body.remainingCapacity, runningJobs: r.body.runningJobs ?? [] };
  } catch {
    return { ...bot, online: false, remainingCapacity: 0, runningJobs: [] };
  }
}

/** 방 1개 job 발사. 성공 false면 호출부에서 다른 봇 재시도. */
async function postJob(bot, usePrivateIp, input) {
  const r = await agentCall(bot, usePrivateIp, '/jobs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
  return { ok: r.ok && r.body?.status !== undefined, status: r.status, body: r.body };
}

async function deleteJob(bot, usePrivateIp, jobId) {
  try { await agentCall(bot, usePrivateIp, `/jobs/${jobId}`, { method: 'DELETE' }); } catch { /* best-effort */ }
}

async function loadBots(prisma) {
  const rows = await prisma.loadtestBot.findMany({ where: { enabled: true }, orderBy: { id: 'asc' } });
  return rows.map((b) => ({ id: b.id, publicIp: b.publicIp, privateIp: b.privateIp, agentPort: b.agentPort }));
}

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
