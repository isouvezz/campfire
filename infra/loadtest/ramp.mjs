#!/usr/bin/env node
// 음성채널 램프업 부하 드라이버.
// 5명 비디오 음성방을 봇 agent에 점진 분배. 서버 죽음은 어드민 /server-health 그라파나로 관찰.
// 사용법: node infra/loadtest/ramp.mjs [--dry-run] [--max-people 400] ...
import { planStep, channelLoad, parseArgs, pickBot, lostJobs, parseBots } from './lib/ramp-plan.mjs';
// 주의: @prisma/client 는 DB 모드에서만 lazy import (--bots 사용 시 prisma 미설치 환경에서도 동작).

const DEFAULTS = {
  peoplePerChannel: 5, video: true, coarseStep: 25, fineStep: 5,
  coarseUntil: 200, maxPeople: 400, stepInterval: 30, durationSec: 2400,
  usePrivateIp: false, dryRun: false, bots: '', realRoom: '', maxSub: 999,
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

function fmtElapsed(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}m${String(s).padStart(2, '0')}s`;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/** 봇별 기대 job 수(expected)와 실제 /status를 비교해 집계 테이블 출력. */
function printAggregate(stepNo, totalPeople, ppc, statuses, expected, elapsedSec) {
  const rooms = Math.round(totalPeople / ppc);
  console.log(`\n[step ${stepNo}] 누적 ${totalPeople}명 (${rooms}방)  경과 ${fmtElapsed(elapsedSec)}`);
  let totalRunning = 0;
  for (const s of statuses) {
    const exp = expected[s.id] ?? 0;
    const act = s.runningJobs.length;
    totalRunning += act;
    const lost = lostJobs(exp, act);
    const cap = `${s.remainingCapacity}`;
    const mark = !s.online ? '✗ offline' : lost > 0 ? `⚠ 기대 ${exp}방/실제 ${act}방 — ${lost}개 유실(봇 CPU 의심)` : '✓';
    console.log(`  ${s.id.padEnd(11)} ${String(act).padStart(3)}방  잔여 ${cap.padStart(4)}  ${mark}`);
  }
  const pub = rooms * ppc;
  const sub = rooms * Math.max(0, ppc - 1);
  console.log(`  합계: ${rooms}방 / ${pub} pub / ${sub} sub (${pub + sub} 시뮬 클라이언트, 봇 실행중 job ${totalRunning})`);
}

async function main() {
  const cfg = parseArgs(process.argv.slice(2), DEFAULTS);
  if (cfg.dryRun) { printDryRun(cfg); return; }
  if (!SECRET) { console.error('LOADTEST_AGENT_SECRET 미설정'); process.exit(1); }

  // 봇 목록: --bots 지정 시 DB 없이 직접 사용(prisma 미로딩), 아니면 DB(LoadtestBot)에서 조회.
  let prisma = null;
  let bots;
  if (cfg.bots) {
    bots = parseBots(cfg.bots);
    console.log(`봇 ${bots.length}대 (--bots 직접 지정): ${bots.map((b) => `${b.id}@${b.publicIp}:${b.agentPort}`).join(', ')}`);
  } else {
    const { PrismaClient } = await import('@prisma/client');
    prisma = new PrismaClient();
    bots = await loadBots(prisma);
    console.log(`봇 ${bots.length}대 DB 로드: ${bots.map((b) => b.id).join(', ')}`);
  }
  if (bots.length === 0) {
    console.error('봇 없음 — --bots 인자를 주거나 seed-loadtest-bots 먼저 실행');
    if (prisma) await prisma.$disconnect();
    process.exit(1);
  }
  if (cfg.realRoom) console.log(`⭐ 1번 방 = 실제 룸 "${cfg.realRoom}" — 이 룸의 URL로 입장해 실부하 체감 (나머지는 합성 방)`);

  // 구독 수 = min(방인원-1, maxSub). maxSub로 실제 앱의 25구독캡 모델 재현.
  const sub = Math.min(Math.max(0, cfg.peoplePerChannel - 1), cfg.maxSub);
  const load = cfg.peoplePerChannel + sub; // 봇 capacity 사용량 = pub + sub
  if (sub < cfg.peoplePerChannel - 1) console.log(`📎 구독 캡 적용: 방인원 ${cfg.peoplePerChannel} → 인당 구독 ${sub} (--max-sub ${cfg.maxSub})`);
  const spawned = []; // { botRef, jobId } — 정리용
  const expected = {}; // botId → 기대 job 수
  let totalPeople = 0;
  let channelIdx = 0;
  let stepNo = 0;
  const startMs = Date.now();
  let aborted = false; // 사용자 Ctrl-C → 즉시 정리·종료
  let halted = false;  // 봇 포화/플랜 완료 → 램프 중단하되 부하는 유지

  // Ctrl-C: 띄운 모든 job 정리 후 종료.
  process.on('SIGINT', async () => {
    if (aborted) return;
    aborted = true;
    console.log(`\n정리 중 — job ${spawned.length}개 DELETE...`);
    await Promise.allSettled(spawned.map((x) => deleteJob(x.botRef, cfg.usePrivateIp, x.jobId)));
    if (prisma) await prisma.$disconnect();
    console.log('정리 완료. 종료.');
    process.exit(0);
  });

  while (!aborted && !halted && totalPeople < cfg.maxPeople) {
    const { channelsToAdd } = planStep(totalPeople, cfg);
    if (channelsToAdd === 0) break;
    stepNo++;

    let added = 0;
    for (let k = 0; k < channelsToAdd; k++) {
      if (aborted) break; // SIGINT 중 추가 발사 방지 (정리 스냅샷 누락 차단)
      const statuses = await Promise.all(bots.map((b) => getStatus(b, cfg.usePrivateIp)));
      const target = pickBot(statuses, load);
      if (!target) {
        console.log(`\n⚠ 전 봇 포화 — ${totalPeople + added * cfg.peoplePerChannel}명에서 봇 한계 도달(서버 아님). 램프 중단(현재 부하 유지).`);
        halted = true;
        break;
      }
      channelIdx++;
      // --real-room 지정 시 1번 방을 실제 룸으로 — 운영자가 그 URL로 들어가 실부하 체감(나머지는 합성 룸)
      const jobId = (cfg.realRoom && channelIdx === 1) ? cfg.realRoom : `ramp-voice-${channelIdx}`;
      const botRef = bots.find((b) => b.id === target.id);
      const r = await postJob(botRef, cfg.usePrivateIp, {
        id: jobId, roomName: jobId, publisherCount: cfg.peoplePerChannel,
        subscriberCount: sub, videoEnabled: cfg.video, durationSec: cfg.durationSec,
      });
      if (!r.ok) {
        console.log(`  ✗ ${jobId} 발사 실패 (bot ${target.id}, status ${r.status}) — 다음 채널 재시도`);
        channelIdx--;
        continue;
      }
      spawned.push({ botRef, jobId });
      expected[target.id] = (expected[target.id] ?? 0) + 1;
      added++;
    }

    totalPeople += added * cfg.peoplePerChannel;
    const finalStatuses = await Promise.all(bots.map((b) => getStatus(b, cfg.usePrivateIp)));
    printAggregate(stepNo, totalPeople, cfg.peoplePerChannel, finalStatuses, expected, Math.floor((Date.now() - startMs) / 1000));

    if (!aborted && !halted) await sleep(cfg.stepInterval * 1000);
  }

  // 사용자가 아직 중단하지 않았으면 현재 부하를 유지한 채 관찰 대기 — Ctrl-C로 정리.
  if (!aborted) {
    const why = halted ? '봇 한계 도달' : `상한 ${cfg.maxPeople}명 도달`;
    console.log(`\n${why} — 현재 부하 유지 중. 그라파나 확인 후 Ctrl-C로 정리하세요.`);
    // keep-alive: nohup/비TTY 환경에선 TTY stdin 핸들이 없어 event loop가 비어 조기 종료됨.
    // 빈 interval로 loop를 살려둬 SIGINT까지 실제로 hold (캠페인 1시간 유지에 필수).
    setInterval(() => {}, 1 << 30);
    await new Promise(() => {});
  }
  if (prisma) await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });

export { buildSchedule };
