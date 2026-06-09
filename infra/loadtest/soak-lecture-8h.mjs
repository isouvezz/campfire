#!/usr/bin/env node
// 강의 교실 8시간 유지(soak) 드라이버 — 2노드 분산 안정성 검증용.
//
// 모델: 12방 × 50명 = 600명. 방 1개 = 전원 카메라 ON 교실
//       (publisher N=50 + subscriber N-1=49 mesh = sim 99/방, grid 레이아웃 — jobs/route.ts:72 모델).
//       녹화(egress) 없음. 램프 후 8h 고정 유지, 5분 워치독으로 죽은 방 재투입.
//
// LiveKit 분산은 room(코스) 단위(ADR-005) → 12방이 livekit-1/2 두 노드로 갈라진다.
// 노드별 실제 분배·메모리 추세·packet loss는 Grafana/redis에서 관찰(이 드라이버 밖).
//
// 사용법:
//   node infra/loadtest/soak-lecture-8h.mjs --dry-run
//   LOADTEST_AGENT_SECRET=xxx node infra/loadtest/soak-lecture-8h.mjs
//   ... --rooms 12 --people 50 --hours 8 --watch 300 [--bots ip1,ip2,...] [--use-private-ip]
//
// 종료: Ctrl-C → 띄운 모든 방 job DELETE 후 정리.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickBot } from './lib/ramp-plan.mjs';

// 스크립트 폴더의 .env.loadtest 자동 로드(있으면). 이미 설정된 env는 덮지 않음.
(function loadDotenv() {
  try {
    const txt = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '.env.loadtest'), 'utf8');
    for (const line of txt.split('\n')) {
      const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/);
      if (!m) continue;
      const val = m[2].trim().replace(/^["']|["']$/g, '');
      if (process.env[m[1]] === undefined) process.env[m[1]] = val;
    }
  } catch { /* 파일 없으면 무시 */ }
})();

const DEFAULTS = {
  rooms: 12,          // 방(코스) 수
  people: 50,         // 방당 인원 — 전원 publisher(카메라 ON) + 각자 (N-1) 구독(mesh)
  hours: 8,           // 유지 시간
  watch: 300,         // 워치독 주기(초)
  stagger: 30,        // 방 발사 간격(초) — LiveKit sysload 노드선택기가 직전 방 부하를 등록할 시간을 줘서 2노드에 고르게 분산되게 함 (작으면 한 노드에 몰림)
  usePrivateIp: false,
  dryRun: false,
  bots: null,         // "ip[:port],ip[:port]" — 주면 DB 안 거치고 직접 사용
};

const SECRET = process.env.LOADTEST_AGENT_SECRET;

function parseArgs(argv, defaults) {
  const cfg = { ...defaults };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') cfg.dryRun = true;
    else if (a === '--use-private-ip') cfg.usePrivateIp = true;
    else if (a === '--rooms') cfg.rooms = Number(argv[++i]);
    else if (a === '--people') cfg.people = Number(argv[++i]);
    else if (a === '--hours') cfg.hours = Number(argv[++i]);
    else if (a === '--watch') cfg.watch = Number(argv[++i]);
    else if (a === '--stagger') cfg.stagger = Number(argv[++i]);
    else if (a === '--bots') cfg.bots = argv[++i];
    else { console.error(`알 수 없는 인자: ${a}`); process.exit(1); }
  }
  return cfg;
}

// 방 1개의 봇 부하 = publisher(N) + subscriber(N-1) = 2N-1. (jobs/route.ts:72 mesh 모델)
function pubOf(people) { return people; }
function subOf(people) { return Math.max(0, people - 1); }
function roomLoad(people) { return pubOf(people) + subOf(people); }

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

async function getStatus(bot, usePrivateIp) {
  try {
    const r = await agentCall(bot, usePrivateIp, '/status');
    if (!r.ok || !r.body) return { ...bot, online: false, remainingCapacity: 0, runningJobs: [] };
    return { ...bot, online: true, remainingCapacity: r.body.remainingCapacity, runningJobs: r.body.runningJobs ?? [] };
  } catch {
    return { ...bot, online: false, remainingCapacity: 0, runningJobs: [] };
  }
}

async function postRoom(bot, usePrivateIp, input) {
  const r = await agentCall(bot, usePrivateIp, '/jobs', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
  return { ok: r.ok && r.body?.status !== undefined, status: r.status, body: r.body };
}

async function deleteJob(bot, usePrivateIp, jobId) {
  try { await agentCall(bot, usePrivateIp, `/jobs/${jobId}`, { method: 'DELETE' }); } catch { /* best-effort */ }
}

/** "1.2.3.4,5.6.7.8:8081" → 봇 배열. 포트 생략 시 8080. */
function parseBotsArg(s) {
  return s.split(',').map((tok, i) => {
    const [host, port] = tok.trim().split(':');
    return { id: `bot-${i + 1}`, publicIp: host, privateIp: null, agentPort: Number(port) || 8080 };
  }).filter((b) => b.publicIp);
}

/** --bots가 있으면 직접 사용(DB 불필요), 없으면 Prisma loadtestBot에서 로드. */
async function loadBots(cfg) {
  if (cfg.bots) return { bots: parseBotsArg(cfg.bots), prisma: null };
  const { PrismaClient } = await import('@prisma/client');
  const prisma = new PrismaClient();
  const rows = await prisma.loadtestBot.findMany({ where: { enabled: true }, orderBy: { id: 'asc' } });
  return { bots: rows.map((b) => ({ id: b.id, publicIp: b.publicIp, privateIp: b.privateIp, agentPort: b.agentPort })), prisma };
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function fmt(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return `${h}h${String(m).padStart(2, '0')}m`;
}

/** 방 1개를 잔여 capacity 최대 봇에 발사. 성공 시 {botRef, jobId}, 실패 시 null. */
async function launchRoom(bots, cfg, jobId, durationSec) {
  const load = roomLoad(cfg.people);
  const statuses = await Promise.all(bots.map((b) => getStatus(b, cfg.usePrivateIp)));
  const target = pickBot(statuses, load);
  if (!target) return { ok: false, reason: 'no-capacity' };
  const botRef = bots.find((b) => b.id === target.id);
  const r = await postRoom(botRef, cfg.usePrivateIp, {
    id: jobId, roomName: jobId, publisherCount: pubOf(cfg.people), subscriberCount: subOf(cfg.people),
    videoEnabled: true, durationSec,
  });
  if (!r.ok) return { ok: false, reason: `post-failed(${r.status})`, botId: target.id };
  return { ok: true, botRef, botId: target.id };
}

function printSnapshot(label, statuses, expectedRooms, elapsedSec, totalSec) {
  console.log(`\n[${label}] 경과 ${fmt(elapsedSec)} / ${fmt(totalSec)}`);
  let running = 0;
  for (const s of statuses) {
    const act = s.runningJobs.length;
    running += act;
    const mark = !s.online ? '✗ offline' : `잔여 ${String(s.remainingCapacity).padStart(4)}`;
    console.log(`  ${s.id.padEnd(11)} ${String(act).padStart(2)}방  ${mark}`);
  }
  const lost = expectedRooms - running;
  const verdict = lost > 0 ? `⚠ ${lost}방 유실 — 재투입 시도` : '✓ 전 방 유지';
  console.log(`  합계 ${running}/${expectedRooms}방  ${verdict}`);
  return running;
}

async function main() {
  const cfg = parseArgs(process.argv.slice(2), DEFAULTS);
  const durationSec = Math.round(cfg.hours * 3600) + 600; // job은 유지시간+10분 여유
  const totalPeople = cfg.rooms * cfg.people;        // 사람 수 (예: 12×50 = 600)
  const totalLoad = cfg.rooms * roomLoad(cfg.people); // sim 부하 = pub+sub (예: 12×99 = 1188)

  if (cfg.dryRun) {
    console.log(`[dry-run] 강의 교실 soak: ${cfg.rooms}방 × ${cfg.people}명 = ${totalPeople}명`);
    console.log(`[dry-run] 방당 전원 카메라 ON: publisher ${pubOf(cfg.people)} + subscriber ${subOf(cfg.people)}(mesh) = 부하 ${roomLoad(cfg.people)}/방 (grid 레이아웃, 녹화 없음)`);
    console.log(`[dry-run] 사람 ${totalPeople}명 ⇒ sim 클라이언트 ${totalLoad}개 (봇 총 capacity ≥ ${totalLoad} 필요)`);
    console.log(`[dry-run] 유지 ${cfg.hours}h, 워치독 ${cfg.watch}s, job durationSec=${durationSec}`);
    console.log(`[dry-run] 방 이름: lecture-soak-1 .. lecture-soak-${cfg.rooms}`);
    return;
  }
  if (!SECRET) { console.error('LOADTEST_AGENT_SECRET 미설정'); process.exit(1); }

  const { bots, prisma } = await loadBots(cfg);
  const disconnect = async () => { if (prisma) await prisma.$disconnect(); };
  if (bots.length === 0) {
    console.error('봇 없음 — --bots ip1,ip2,... 로 주거나 seed-loadtest-bots 먼저 실행');
    await disconnect();
    process.exit(1);
  }

  // 사전 capacity 점검 (sim 부하 기준).
  const pre = await Promise.all(bots.map((b) => getStatus(b, cfg.usePrivateIp)));
  const online = pre.filter((b) => b.online);
  const totalCap = online.reduce((s, b) => s + b.remainingCapacity, 0);
  console.log(`봇 ${bots.length}대 중 online ${online.length}대, 총 잔여 capacity ${totalCap} (필요 ${totalLoad} = ${totalPeople}명 mesh)`);
  if (online.length === 0) { console.error('online 봇 없음 — 중단'); await disconnect(); process.exit(1); }
  if (totalCap < totalLoad) {
    console.error(`⚠ capacity 부족: ${totalCap} < ${totalLoad}. 봇을 더 띄우거나 --rooms/--people를 낮추세요.`);
    await disconnect();
    process.exit(1);
  }

  const startMs = Date.now();
  const live = new Map(); // jobId → botRef (현재 떠 있다고 기대하는 방)
  let aborted = false;

  process.on('SIGINT', async () => {
    if (aborted) return;
    aborted = true;
    console.log(`\n정리 중 — 방 ${live.size}개 DELETE...`);
    await Promise.allSettled([...live.entries()].map(([jobId, botRef]) => deleteJob(botRef, cfg.usePrivateIp, jobId)));
    await disconnect();
    console.log('정리 완료. 종료.');
    process.exit(0);
  });

  // 1) 램프: 12방 순차 발사(stagger).
  console.log(`\n=== 램프 시작: ${cfg.rooms}방 × ${cfg.people}명(전원 캠) = ${totalPeople}명 / sim ${totalLoad} ===`);
  for (let i = 1; i <= cfg.rooms && !aborted; i++) {
    const jobId = `lecture-soak-${i}`;
    const r = await launchRoom(bots, cfg, jobId, durationSec);
    if (r.ok) {
      live.set(jobId, r.botRef);
      console.log(`  ✓ ${jobId} → ${r.botId}`);
    } else {
      console.log(`  ✗ ${jobId} 발사 실패 (${r.reason}) — 워치독에서 재시도`);
    }
    await sleep(cfg.stagger * 1000);
  }
  const after = await Promise.all(bots.map((b) => getStatus(b, cfg.usePrivateIp)));
  printSnapshot('램프 완료', after, cfg.rooms, Math.floor((Date.now() - startMs) / 1000), cfg.hours * 3600);
  console.log('\n→ 이제 노드 분산을 redis/Grafana에서 확인하세요 (시나리오 문서 STEP 3).');
  console.log('→ 8h 유지 + 5분 워치독 시작. Ctrl-C로 종료·정리.');

  // 2) 워치독: 주기적으로 유실 방 재투입.
  const totalSec = cfg.hours * 3600;
  while (!aborted) {
    await sleep(cfg.watch * 1000);
    if (aborted) break;
    const elapsed = Math.floor((Date.now() - startMs) / 1000);
    if (elapsed >= totalSec) {
      console.log(`\n=== ${cfg.hours}h 도달 — 정리 후 종료 ===`);
      await Promise.allSettled([...live.entries()].map(([jobId, botRef]) => deleteJob(botRef, cfg.usePrivateIp, jobId)));
      break;
    }
    const statuses = await Promise.all(bots.map((b) => getStatus(b, cfg.usePrivateIp)));
    printSnapshot('워치독', statuses, cfg.rooms, elapsed, totalSec);

    // 실제 떠 있는 jobId 집합.
    const runningIds = new Set(statuses.flatMap((s) => s.runningJobs.map((j) => (typeof j === 'string' ? j : j.id))));
    const remainSec = Math.max(60, durationSec - elapsed);
    for (const jobId of [...live.keys()]) {
      if (runningIds.has(jobId)) continue;
      // 유실된 방 → 재투입.
      const r = await launchRoom(bots, cfg, jobId, remainSec);
      if (r.ok) { live.set(jobId, r.botRef); console.log(`  ↻ ${jobId} 재투입 → ${r.botId}`); }
      else console.log(`  ✗ ${jobId} 재투입 실패 (${r.reason})`);
    }
  }
  await disconnect();
  console.log('\n=== soak 종료 ===');
}

main().catch((e) => { console.error(e); process.exit(1); });
