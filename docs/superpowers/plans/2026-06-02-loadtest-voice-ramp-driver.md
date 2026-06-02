# 음성채널 램프업 부하 드라이버 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 5명짜리 비디오 음성방을 봇 4대 agent에 직접 분배하며 점진적으로(적응형 스텝) 램프업하여 서버 임계 동접 수를 찾는 독립 CLI 드라이버를 만든다.

**Architecture:** 순수 로직(스텝 계획·봇 선택·인자 파싱)을 `infra/loadtest/lib/ramp-plan.mjs`로 분리해 단위 테스트하고, I/O(DB 봇 조회·agent HTTP·출력·정리)는 `infra/loadtest/ramp.mjs` 드라이버에 둔다. 봇 목록은 DB `LoadtestBot`(enabled)에서 읽고, 부하는 각 봇의 `POST /jobs`(Bearer)로 직접 주입한다. raw LiveKit 방(`ramp-voice-N`)을 쓰므로 채널 seed가 필요 없다.

**Tech Stack:** Node 20+ ESM(.mjs), `node:test`(단위 테스트), `fetch`(agent HTTP), `@prisma/client`(봇 조회). 추가 의존성 없음.

**관련 스펙:** `docs/superpowers/specs/2026-06-02-loadtest-voice-ramp-driver-design.md`

---

## File Structure

| 파일 | 책임 |
|---|---|
| `infra/loadtest/lib/ramp-plan.mjs` (생성) | 순수 함수: `channelLoad`, `planStep`, `pickBot`, `lostJobs`, `parseArgs` |
| `infra/loadtest/agent/test/ramp-plan.test.mjs` (생성) | 위 순수 함수 단위 테스트 (`node --test`) |
| `infra/loadtest/ramp.mjs` (생성) | 드라이버: CLI 진입, 봇 DB 조회, agent HTTP, 메인 루프, 집계 출력, SIGINT 정리 |
| `infra/loadtest/README.md` (수정) | 램프 드라이버 사용법 섹션 추가 |

기존 `infra/loadtest/agent/`(server/jobs/auth/spawn)는 **수정하지 않는다**. `agent/test/` 디렉터리는 이미 `node --test --test-reporter=spec test/`로 돌도록 설정돼 있어(`infra/loadtest/agent/package.json`) 신규 테스트가 자동 포함된다.

---

## Task 1: 순수 함수 — channelLoad + planStep

**Files:**
- Create: `infra/loadtest/lib/ramp-plan.mjs`
- Test: `infra/loadtest/agent/test/ramp-plan.test.mjs`

- [ ] **Step 1: 실패하는 테스트 작성**

`infra/loadtest/agent/test/ramp-plan.test.mjs` 생성:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { channelLoad, planStep } from '../../lib/ramp-plan.mjs';

test('channelLoad: 5명 방 = pub5 + sub4 = 9', () => {
  assert.equal(channelLoad(5), 9);
});
test('channelLoad: 1명 방 = pub1 + sub0 = 1', () => {
  assert.equal(channelLoad(1), 1);
});

const CFG = { coarseStep: 25, fineStep: 5, coarseUntil: 200, peoplePerChannel: 5, maxPeople: 400 };

test('planStep: 거친 구간(<200)은 +25명/5방', () => {
  assert.deepEqual(planStep(0, CFG), { stepPeople: 25, channelsToAdd: 5 });
  assert.deepEqual(planStep(175, CFG), { stepPeople: 25, channelsToAdd: 5 });
});
test('planStep: 정밀 구간(>=200)은 +5명/1방', () => {
  assert.deepEqual(planStep(200, CFG), { stepPeople: 5, channelsToAdd: 1 });
  assert.deepEqual(planStep(305, CFG), { stepPeople: 5, channelsToAdd: 1 });
});
test('planStep: maxPeople 도달 시 0', () => {
  assert.deepEqual(planStep(400, CFG), { stepPeople: 0, channelsToAdd: 0 });
});
test('planStep: 남은 인원이 채널당 인원 미만이면 0방', () => {
  assert.deepEqual(planStep(398, CFG), { stepPeople: 0, channelsToAdd: 0 });
});
test('planStep: 상한 직전 부분 스텝은 채널 단위로 절삭', () => {
  // 190에서 거친 스텝 25면 215지만 max 가정 200이면 10명(2방)으로 절삭
  const cfg = { ...CFG, maxPeople: 200 };
  assert.deepEqual(planStep(190, cfg), { stepPeople: 10, channelsToAdd: 2 });
});
```

- [ ] **Step 2: 테스트가 실패하는지 확인**

Run: `node --test infra/loadtest/agent/test/ramp-plan.test.mjs`
Expected: FAIL — `Cannot find module '../../lib/ramp-plan.mjs'`

- [ ] **Step 3: 최소 구현 작성**

`infra/loadtest/lib/ramp-plan.mjs` 생성:

```js
// 램프 드라이버 순수 로직 — I/O 없음, 단위 테스트 대상.

/** 방 1개의 봇 부하 = publisher + subscriber(= pub-1). ppc=5 → 9. */
export function channelLoad(peoplePerChannel) {
  const sub = Math.max(0, peoplePerChannel - 1);
  return peoplePerChannel + sub;
}

/**
 * 현재 누적 인원에서 다음 스텝 계획.
 * coarseUntil 미만은 coarseStep, 이상은 fineStep. maxPeople 상한에서 채널 단위로 절삭.
 * @param {number} totalPeople 현재까지 투입한 인원
 * @param {{coarseStep:number,fineStep:number,coarseUntil:number,peoplePerChannel:number,maxPeople:number}} config
 * @returns {{stepPeople:number, channelsToAdd:number}}
 */
export function planStep(totalPeople, config) {
  const { coarseStep, fineStep, coarseUntil, peoplePerChannel, maxPeople } = config;
  if (totalPeople >= maxPeople) return { stepPeople: 0, channelsToAdd: 0 };
  let stepPeople = totalPeople < coarseUntil ? coarseStep : fineStep;
  if (totalPeople + stepPeople > maxPeople) stepPeople = maxPeople - totalPeople;
  const channelsToAdd = Math.floor(stepPeople / peoplePerChannel);
  return { stepPeople: channelsToAdd * peoplePerChannel, channelsToAdd };
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `node --test infra/loadtest/agent/test/ramp-plan.test.mjs`
Expected: PASS — 8 tests passing

- [ ] **Step 5: 커밋**

```bash
git add infra/loadtest/lib/ramp-plan.mjs infra/loadtest/agent/test/ramp-plan.test.mjs
git commit -m "feat(loadtest): 램프 스텝 계획 순수 함수(channelLoad/planStep) + 테스트"
```

---

## Task 2: 순수 함수 — pickBot + lostJobs

**Files:**
- Modify: `infra/loadtest/lib/ramp-plan.mjs`
- Test: `infra/loadtest/agent/test/ramp-plan.test.mjs`

- [ ] **Step 1: 실패하는 테스트 추가**

`infra/loadtest/agent/test/ramp-plan.test.mjs` 상단 import에 `pickBot, lostJobs` 추가:

```js
import { channelLoad, planStep, pickBot, lostJobs } from '../../lib/ramp-plan.mjs';
```

파일 끝에 테스트 추가:

```js
test('pickBot: 잔여 가장 큰 online 봇 선택', () => {
  const bots = [
    { id: 'a', online: true, remainingCapacity: 90 },
    { id: 'b', online: true, remainingCapacity: 120 },
    { id: 'c', online: true, remainingCapacity: 50 },
  ];
  assert.equal(pickBot(bots, 9).id, 'b');
});
test('pickBot: offline 봇 제외', () => {
  const bots = [
    { id: 'a', online: false, remainingCapacity: 700 },
    { id: 'b', online: true, remainingCapacity: 30 },
  ];
  assert.equal(pickBot(bots, 9).id, 'b');
});
test('pickBot: 방 1개 부하(9) 못 받으면 null', () => {
  const bots = [
    { id: 'a', online: true, remainingCapacity: 8 },
    { id: 'b', online: true, remainingCapacity: 5 },
  ];
  assert.equal(pickBot(bots, 9), null);
});
test('pickBot: 빈 배열 → null', () => {
  assert.equal(pickBot([], 9), null);
});

test('lostJobs: 실제가 기대보다 적으면 유실분', () => {
  assert.equal(lostJobs(10, 7), 3);
});
test('lostJobs: 실제 >= 기대면 0', () => {
  assert.equal(lostJobs(10, 10), 0);
  assert.equal(lostJobs(10, 12), 0);
});
```

- [ ] **Step 2: 테스트가 실패하는지 확인**

Run: `node --test infra/loadtest/agent/test/ramp-plan.test.mjs`
Expected: FAIL — `pickBot is not a function` (또는 import 에러)

- [ ] **Step 3: 최소 구현 추가**

`infra/loadtest/lib/ramp-plan.mjs` 끝에 추가:

```js
/**
 * 방 1개를 받을 수 있는 online 봇 중 잔여 capacity 최대를 선택. 없으면 null.
 * @param {Array<{id:string, online:boolean, remainingCapacity:number}>} bots
 * @param {number} loadPerChannel 방 1개의 부하(= channelLoad)
 */
export function pickBot(bots, loadPerChannel) {
  const eligible = bots.filter((b) => b.online && b.remainingCapacity >= loadPerChannel);
  if (eligible.length === 0) return null;
  return eligible.reduce((best, b) => (b.remainingCapacity > best.remainingCapacity ? b : best));
}

/** 기대 job 수보다 실제 적으면 유실분(봇 CPU 의심 신호). */
export function lostJobs(expectedCount, actualCount) {
  return Math.max(0, expectedCount - actualCount);
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `node --test infra/loadtest/agent/test/ramp-plan.test.mjs`
Expected: PASS — 14 tests passing

- [ ] **Step 5: 커밋**

```bash
git add infra/loadtest/lib/ramp-plan.mjs infra/loadtest/agent/test/ramp-plan.test.mjs
git commit -m "feat(loadtest): 봇 선택/유실 감지 순수 함수(pickBot/lostJobs) + 테스트"
```

---

## Task 3: 순수 함수 — parseArgs (CLI 인자 파서)

**Files:**
- Modify: `infra/loadtest/lib/ramp-plan.mjs`
- Test: `infra/loadtest/agent/test/ramp-plan.test.mjs`

- [ ] **Step 1: 실패하는 테스트 추가**

import에 `parseArgs` 추가 후 파일 끝에:

```js
const DEFAULTS = {
  peoplePerChannel: 5, video: true, coarseStep: 25, fineStep: 5,
  coarseUntil: 200, maxPeople: 400, stepInterval: 30, durationSec: 2400,
  usePrivateIp: false, dryRun: false,
};

test('parseArgs: 기본값 유지', () => {
  assert.deepEqual(parseArgs([], DEFAULTS), DEFAULTS);
});
test('parseArgs: --key value 로 숫자 덮어쓰기 (kebab→camel)', () => {
  const r = parseArgs(['--max-people', '600', '--people-per-channel', '5'], DEFAULTS);
  assert.equal(r.maxPeople, 600);
  assert.equal(typeof r.maxPeople, 'number');
});
test('parseArgs: boolean 플래그는 존재만으로 true', () => {
  const r = parseArgs(['--dry-run'], DEFAULTS);
  assert.equal(r.dryRun, true);
});
test('parseArgs: --no-key 로 boolean false', () => {
  const r = parseArgs(['--no-video'], DEFAULTS);
  assert.equal(r.video, false);
});
test('parseArgs: 알 수 없는 플래그는 무시', () => {
  const r = parseArgs(['--bogus', 'x'], DEFAULTS);
  assert.deepEqual(r, DEFAULTS);
});
```

- [ ] **Step 2: 테스트가 실패하는지 확인**

Run: `node --test infra/loadtest/agent/test/ramp-plan.test.mjs`
Expected: FAIL — `parseArgs is not a function`

- [ ] **Step 3: 최소 구현 추가**

`infra/loadtest/lib/ramp-plan.mjs` 끝에 추가:

```js
function camel(s) {
  return s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

/**
 * `--kebab-key value`(숫자/문자) 및 `--flag` / `--no-flag`(boolean) 파서.
 * defaults에 없는 키는 무시한다. 기본값 타입(number/boolean)에 맞춰 캐스팅.
 * @param {string[]} argv process.argv.slice(2)
 * @param {Record<string, number|boolean|string>} defaults
 */
export function parseArgs(argv, defaults) {
  const out = { ...defaults };
  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith('--')) continue;
    const raw = tok.slice(2);
    if (raw.startsWith('no-')) {
      const ck = camel(raw.slice(3));
      if (typeof defaults[ck] === 'boolean') { out[ck] = false; continue; }
    }
    const ck = camel(raw);
    if (!(ck in defaults)) {
      if (typeof defaults[ck] !== 'boolean') i++; // value-bearing unknown: skip its value
      continue;
    }
    if (typeof defaults[ck] === 'boolean') {
      out[ck] = true;
    } else {
      const val = argv[++i];
      out[ck] = typeof defaults[ck] === 'number' ? Number(val) : val;
    }
  }
  return out;
}
```

- [ ] **Step 4: 테스트 통과 확인**

Run: `node --test infra/loadtest/agent/test/ramp-plan.test.mjs`
Expected: PASS — 19 tests passing

- [ ] **Step 5: 커밋**

```bash
git add infra/loadtest/lib/ramp-plan.mjs infra/loadtest/agent/test/ramp-plan.test.mjs
git commit -m "feat(loadtest): CLI 인자 파서(parseArgs) 순수 함수 + 테스트"
```

---

## Task 4: 드라이버 골격 — DEFAULTS, parseArgs 연결, --dry-run 스케줄 출력

**Files:**
- Create: `infra/loadtest/ramp.mjs`

`--dry-run`은 DB/agent를 건드리지 않고 `planStep`만으로 전체 램프 스케줄을 출력한다. 이걸로 적응형 전환 경계가 의도대로인지 무부하 검증한다.

- [ ] **Step 1: 드라이버 골격 작성**

`infra/loadtest/ramp.mjs` 생성:

```js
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
```

- [ ] **Step 2: dry-run 실행으로 스케줄 확인**

Run: `node infra/loadtest/ramp.mjs --dry-run --max-people 215`
Expected: 거친 스텝(+25)이 8번(200까지) 찍히고, 200부터 +5(정밀)로 215까지. 마지막 줄 누적 215명 / 43방.

- [ ] **Step 3: 커밋**

```bash
git add infra/loadtest/ramp.mjs
git commit -m "feat(loadtest): 램프 드라이버 골격 + --dry-run 스케줄 출력"
```

---

## Task 5: agent HTTP 헬퍼 + DB 봇 조회

**Files:**
- Modify: `infra/loadtest/ramp.mjs`

기존 `apps/admin/src/lib/loadtest-agent-client.ts`와 동일한 호출 규약(Bearer, 5s 타임아웃, `/status`·`/jobs`·`DELETE /jobs/{id}`)을 .mjs로 인라인 구현한다.

- [ ] **Step 1: import 및 헬퍼 추가**

`infra/loadtest/ramp.mjs`의 import 블록을 교체:

```js
import { planStep, channelLoad, parseArgs, pickBot, lostJobs } from './lib/ramp-plan.mjs';
import { PrismaClient } from '@prisma/client';
```

`DEFAULTS` 선언 아래에 추가:

```js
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
```

- [ ] **Step 2: 구문 검증(타입/임포트 깨짐 없는지)**

Run: `node --check infra/loadtest/ramp.mjs`
Expected: 출력 없음(구문 OK). dry-run도 여전히 동작: `node infra/loadtest/ramp.mjs --dry-run --max-people 25` → step 1 한 줄.

- [ ] **Step 3: 커밋**

```bash
git add infra/loadtest/ramp.mjs
git commit -m "feat(loadtest): agent HTTP 헬퍼(getStatus/postJob/deleteJob) + DB 봇 조회"
```

---

## Task 6: 메인 램프 루프 + 집계 출력 + 봇 유실 감지

**Files:**
- Modify: `infra/loadtest/ramp.mjs`

- [ ] **Step 1: 루프/출력/정리 구현**

`infra/loadtest/ramp.mjs`의 `main` 함수와 그 아래 `export`를 다음으로 교체:

```js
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

  const prisma = new PrismaClient();
  const bots = await loadBots(prisma);
  if (bots.length === 0) { console.error('enabled 봇 없음 — seed-loadtest-bots 먼저 실행'); process.exit(1); }
  console.log(`봇 ${bots.length}대 로드: ${bots.map((b) => b.id).join(', ')}`);

  const load = channelLoad(cfg.peoplePerChannel);
  const sub = Math.max(0, cfg.peoplePerChannel - 1);
  const spawned = []; // { botRef, jobId } — 정리용
  const expected = {}; // botId → 기대 job 수
  let totalPeople = 0;
  let channelIdx = 0;
  const startMs = Date.now();
  let stopping = false;

  // Ctrl-C: 띄운 모든 job 정리 후 종료.
  process.on('SIGINT', async () => {
    if (stopping) return;
    stopping = true;
    console.log(`\n정리 중 — job ${spawned.length}개 DELETE...`);
    await Promise.allSettled(spawned.map((x) => deleteJob(x.botRef, cfg.usePrivateIp, x.jobId)));
    await prisma.$disconnect();
    console.log('정리 완료. 종료.');
    process.exit(0);
  });

  while (!stopping && totalPeople < cfg.maxPeople) {
    const { channelsToAdd, stepPeople } = planStep(totalPeople, cfg);
    if (channelsToAdd === 0) break;

    let added = 0;
    for (let k = 0; k < channelsToAdd; k++) {
      const statuses = await Promise.all(bots.map((b) => getStatus(b, cfg.usePrivateIp)));
      const target = pickBot(statuses, load);
      if (!target) {
        console.log(`\n⚠ 전 봇 포화 — ${totalPeople + added * cfg.peoplePerChannel}명에서 봇 한계 도달(서버 아님). 램프 중단.`);
        stopping = true;
        break;
      }
      channelIdx++;
      const jobId = `ramp-voice-${channelIdx}`;
      const botRef = bots.find((b) => b.id === target.id);
      const r = await postJob(botRef, cfg.usePrivateIp, {
        id: jobId, roomName: jobId, publisherCount: cfg.peoplePerChannel,
        subscriberCount: sub, videoEnabled: cfg.video, durationSec: cfg.durationSec,
      });
      if (!r.ok) {
        console.log(`  ✗ ${jobId} 발사 실패 (bot ${target.id}, status ${r.status}) — 다음 스텝 재시도`);
        channelIdx--;
        continue;
      }
      spawned.push({ botRef, jobId });
      expected[target.id] = (expected[target.id] ?? 0) + 1;
      added++;
    }

    totalPeople += added * cfg.peoplePerChannel;
    const statuses = await Promise.all(bots.map((b) => getStatus(b, cfg.usePrivateIp)));
    printAggregate(spawned.length === 0 ? 0 : Math.ceil(totalPeople / Math.max(1, stepPeople)), totalPeople, cfg.peoplePerChannel, statuses, expected, Math.floor((Date.now() - startMs) / 1000));

    if (!stopping) await sleep(cfg.stepInterval * 1000);
  }

  if (!stopping) {
    console.log(`\n상한 ${cfg.maxPeople}명 도달. 그라파나 확인 후 Ctrl-C로 정리하세요.`);
    // 상한 도달 시 job들은 durationSec까지 유지 — 관찰 시간 확보. 무한 대기.
    await new Promise(() => {});
  }
  await prisma.$disconnect();
}

main().catch((e) => { console.error(e); process.exit(1); });

export { buildSchedule };
```

> 참고: `Date.now()`는 일반 Node 런타임에서 정상 동작한다(워크플로 스크립트 제약과 무관 — 이건 독립 CLI다).

- [ ] **Step 2: 구문 검증 + dry-run 회귀**

Run: `node --check infra/loadtest/ramp.mjs && node infra/loadtest/ramp.mjs --dry-run --max-people 215 | tail -3`
Expected: 구문 OK, dry-run 마지막 줄 누적 215명 부근.

- [ ] **Step 3: 순수 함수 회귀 테스트**

Run: `node --test infra/loadtest/agent/test/ramp-plan.test.mjs`
Expected: PASS — 19 tests passing (드라이버 변경이 순수 함수 깨지 않음 확인)

- [ ] **Step 4: 커밋**

```bash
git add infra/loadtest/ramp.mjs
git commit -m "feat(loadtest): 메인 램프 루프 + 집계 출력 + 봇 유실 감지 + SIGINT 정리"
```

---

## Task 7: README 사용법 + 최종 검증

**Files:**
- Modify: `infra/loadtest/README.md`

- [ ] **Step 1: README에 섹션 추가**

`infra/loadtest/README.md` 끝에 추가(파일이 없으면 생성):

````markdown
## 음성채널 램프업 드라이버 (`ramp.mjs`)

5명짜리 비디오 음성방을 봇 agent에 점진 분배하며 서버 임계 동접 수를 찾는다.
서버 죽음 판정은 어드민 `/server-health`의 Grafana + LiveKit 노드 카드로 관찰한다.

### 사전 조건
- `pnpm tsx prisma/seed-loadtest-bots.ts` 로 봇 4대가 DB에 등록돼 있을 것
- 각 봇 VM에 loadtest agent 가동 중일 것
- 환경변수: `LOADTEST_AGENT_SECRET`(필수), `DATABASE_URL`

### 무부하 스케줄 미리보기
```bash
node infra/loadtest/ramp.mjs --dry-run --max-people 400
```

### 실제 램프업
```bash
LOADTEST_AGENT_SECRET=... node infra/loadtest/ramp.mjs --max-people 400 --step-interval 30
# 같은 VCN(web-1)에서 실행 시 private IP 경유:
LOADTEST_AGENT_SECRET=... node infra/loadtest/ramp.mjs --use-private-ip
```

### 주요 플래그
| 플래그 | 기본 | 의미 |
|---|---|---|
| `--people-per-channel` | 5 | 방당 인원(pub=N, sub=N-1) |
| `--no-video` | (video on) | 카메라 OFF |
| `--coarse-step` / `--fine-step` | 25 / 5 | 거친/정밀 스텝(명) |
| `--coarse-until` | 200 | 정밀 전환 경계(명) |
| `--max-people` | 400 | 안전 상한(명) |
| `--step-interval` | 30 | 스텝 간 대기(초) |
| `--duration-sec` | 2400 | 각 job 수명(초) |
| `--use-private-ip` | off | VCN 내부 private IP 경유 |
| `--dry-run` | off | 호출 없이 스케줄만 출력 |

### 읽는 법
- 출력의 `⚠ N개 유실(봇 CPU 의심)` → **봇이 먼저 죽은 것**, 서버 한계 미측정
- 봇 다 ✓인데 그라파나에서 LiveKit이 꺾임 → **서버 임계점**
- Ctrl-C → 띄운 job 전부 정리(미정리 시 `--duration-sec` 만료로 자동 종료)
````

- [ ] **Step 2: 전체 테스트 최종 확인**

Run: `cd infra/loadtest/agent && node --test --test-reporter=spec test/`
Expected: 기존 agent 테스트 + ramp-plan 19개 모두 PASS

- [ ] **Step 3: 커밋**

```bash
git add infra/loadtest/README.md
git commit -m "docs(loadtest): 램프업 드라이버 사용법 README 추가"
```

---

## Self-Review 결과

**Spec coverage:**
- 2.범위(부하주입/봇보고만, 서버판정 제외) → Task 6 루프 + README 읽는 법 ✓
- 3.2 raw 방(seed 불필요) → Task 6 `roomName: ramp-voice-N` ✓
- 3.3 5명 mesh(pub5/sub4/부하9) → Task 1 channelLoad + Task 6 postJob ✓
- 3.4 적응형 램프 → Task 1 planStep + Task 4 dry-run ✓
- 4.파라미터 전체 → Task 3 parseArgs + DEFAULTS + README 표 ✓
- 5.봇 DB 조회 + use-private-ip → Task 5 loadBots/baseUrl ✓
- 6.핵심 루프 → Task 6 ✓
- 7.봇 vs 서버 구분(유실 감지) → Task 2 lostJobs + Task 6 printAggregate ✓
- 8.출력 형식 → Task 6 printAggregate ✓
- 9.정리(SIGINT + duration 백스톱) → Task 6 SIGINT 핸들러 ✓
- 10.파일/테스트 구조 → Task 1~7 매핑 ✓

**Placeholder scan:** 모든 코드 스텝에 실제 코드 포함, TBD 없음.

**Type consistency:** `channelLoad`/`planStep`/`pickBot`/`lostJobs`/`parseArgs` 시그니처가 Task 1~3 정의와 Task 4~6 사용처에서 일치. `getStatus`가 반환하는 `{id, online, remainingCapacity, runningJobs}` 형태를 `pickBot`(online/remainingCapacity)과 `printAggregate`(runningJobs)가 동일하게 소비.
