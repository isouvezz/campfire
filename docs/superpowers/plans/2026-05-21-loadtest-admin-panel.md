# Admin 부하 테스트 패널 구현 계획

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admin 패널에서 부하 테스트(강의실/음성채널) 시나리오를 직접 트리거하고, 4대 봇 fleet의 잔여 capacity·진행 중 job을 실시간 관리.

**Architecture:** 각 generator VM(4대)에 Node HTTP daemon(`loadtest-agent`)을 systemd로 띄우고, admin Next.js API가 bearer token으로 호출. 봇 등록·job 이력은 Prisma 테이블 2개 신규 추가(LoadtestBot, LoadtestJob). admin UI는 `/load-test`에서 5초 polling으로 봇 상태·잔여 capacity·진행 중 job을 표시, 인원 초과 시 빨강 경고.

**Tech Stack:** Node 20 (agent), Next.js 14 App Router (admin), Prisma + Postgres, NextAuth, Zod, Vitest, Playwright. LiveKit `lk` CLI는 generator VM에 이미 설치돼 있음.

**연관 문서:**
- 설계: `docs/superpowers/specs/2026-05-21-loadtest-admin-panel-design.md`
- generator VM 셋업: `docs/runbook/loadtest-generator-vm.md`

**봇 fleet (4대, 16 OCPU/32 GB, cap 350):**

| id | publicIp |
|---|---|
| loadtest-1 | 130.162.141.243 |
| loadtest-2 | 217.142.146.128 |
| loadtest-3 | 132.145.85.248 |
| loadtest-4 | 193.122.99.124 |

---

## File Structure

새로 생성 / 수정할 파일:

```
infra/loadtest/agent/                  ← NEW. generator VM에 배포되는 데몬.
├── server.mjs                          (Node 20 vanilla http 데몬 — Bearer 인증, fork lk perf, 상태)
├── lib/
│   ├── jobs.mjs                        (running jobs Map + capacity 계산)
│   ├── spawn-lk.mjs                    (lk perf load-test fork 래퍼)
│   └── auth.mjs                        (Bearer token 검증)
├── test/
│   ├── jobs.test.mjs                   (node --test, capacity·status 단위 테스트)
│   ├── auth.test.mjs                   (Bearer 검증)
│   └── server.test.mjs                 (HTTP 엔드포인트 통합 — spawn-lk mock)
├── systemd/
│   └── loadtest-agent.service          (systemd unit)
├── package.json                        (scripts: start, test. no runtime deps)
└── README.md                           (배포 절차 + curl 검증)

prisma/
├── schema.prisma                       MODIFY: LoadtestBot, LoadtestJob, enums 추가
├── seed-loadtest-bots.ts              NEW: 4대 봇 upsert
└── seed-loadtest-voice-channels.ts    NEW: voice-loadtest-1..N Channel type=VOICE upsert

apps/admin/src/
├── lib/
│   ├── loadtest-agent-client.ts       NEW: 각 봇 agent로 fetch
│   └── loadtest-agent-client.test.ts  NEW
├── app/api/v1/admin/loadtest/
│   ├── bots/route.ts                  NEW: GET 봇 목록 + 실시간 status 머지
│   ├── targets/route.ts               NEW: GET 강의실/음성채널 후보
│   ├── jobs/route.ts                  NEW: GET 목록, POST 생성
│   ├── jobs/[id]/route.ts             NEW: DELETE 중단
│   └── jobs/[id]/log/route.ts         NEW: GET 로그 tail proxy
├── app/load-test/
│   ├── page.tsx                       NEW
│   ├── _lib.ts                        NEW: 룸명 합성, 잔여 cap 계산 helper
│   ├── _lib.test.ts                   NEW
│   └── _components/
│       ├── BotFleetCard.tsx           NEW
│       ├── NewTestForm.tsx            NEW (zod, 빨강 cap 경고)
│       ├── RunningJobsTable.tsx       NEW
│       └── RecentJobsTable.tsx        NEW
└── components/AdminSidebar.tsx        MODIFY: '부하 테스트' nav 항목 추가

apps/admin/e2e/
└── load-test.spec.ts                  NEW Playwright E2E

infra/terraform-loadtest/
└── main.tf                            MODIFY (선택, Phase F): count = 4
```

---

# Phase A — Agent 데몬 (로컬 개발 + 단위 테스트)

> 이 단계는 generator VM 없이 로컬에서 모두 검증 가능. 마지막 Task A11에서 기존 봇 1대(loadtest-1)에 실 배포·smoke 테스트.

### Task A1: Agent 프로젝트 스캐폴드

**Files:**
- Create: `infra/loadtest/agent/package.json`
- Create: `infra/loadtest/agent/.gitignore`

- [ ] **Step 1: 디렉토리 + package.json 생성**

```bash
mkdir -p infra/loadtest/agent/lib infra/loadtest/agent/test infra/loadtest/agent/systemd
```

`infra/loadtest/agent/package.json`:
```json
{
  "name": "loadtest-agent",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "engines": { "node": ">=20" },
  "scripts": {
    "start": "node server.mjs",
    "test": "node --test --test-reporter=spec test/"
  }
}
```

- [ ] **Step 2: .gitignore**

`infra/loadtest/agent/.gitignore`:
```
node_modules/
logs/
.env.loadtest-agent
*.log
```

- [ ] **Step 3: Commit**

```bash
git add infra/loadtest/agent/package.json infra/loadtest/agent/.gitignore
git commit -m "🌱 feat(loadtest-agent): scaffold agent project structure"
```

---

### Task A2: Bearer 인증 모듈

**Files:**
- Create: `infra/loadtest/agent/lib/auth.mjs`
- Test: `infra/loadtest/agent/test/auth.test.mjs`

- [ ] **Step 1: 실패 테스트 작성**

`infra/loadtest/agent/test/auth.test.mjs`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyBearer } from '../lib/auth.mjs';

test('missing header → false', () => {
  assert.equal(verifyBearer(null, 'secret'), false);
});

test('wrong scheme → false', () => {
  assert.equal(verifyBearer('Basic abc', 'secret'), false);
});

test('correct token → true', () => {
  assert.equal(verifyBearer('Bearer secret', 'secret'), true);
});

test('wrong token → false', () => {
  assert.equal(verifyBearer('Bearer nope', 'secret'), false);
});

test('empty secret config → false even if header matches', () => {
  assert.equal(verifyBearer('Bearer ', ''), false);
});
```

- [ ] **Step 2: 실패 확인**

```bash
cd infra/loadtest/agent && node --test test/auth.test.mjs
```
Expected: FAIL — Cannot find module `../lib/auth.mjs`

- [ ] **Step 3: 구현**

`infra/loadtest/agent/lib/auth.mjs`:
```js
import { timingSafeEqual } from 'node:crypto';

export function verifyBearer(headerValue, expectedSecret) {
  if (!expectedSecret) return false;
  if (typeof headerValue !== 'string') return false;
  const prefix = 'Bearer ';
  if (!headerValue.startsWith(prefix)) return false;
  const token = headerValue.slice(prefix.length);
  if (token.length !== expectedSecret.length) return false;
  return timingSafeEqual(Buffer.from(token), Buffer.from(expectedSecret));
}
```

- [ ] **Step 4: 통과 확인**

```bash
cd infra/loadtest/agent && node --test test/auth.test.mjs
```
Expected: 5 PASS

- [ ] **Step 5: Commit**

```bash
git add infra/loadtest/agent/lib/auth.mjs infra/loadtest/agent/test/auth.test.mjs
git commit -m "✨ feat(loadtest-agent): bearer token auth helper"
```

---

### Task A3: Jobs registry + capacity 계산

**Files:**
- Create: `infra/loadtest/agent/lib/jobs.mjs`
- Test: `infra/loadtest/agent/test/jobs.test.mjs`

- [ ] **Step 1: 실패 테스트 작성**

`infra/loadtest/agent/test/jobs.test.mjs`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JobsRegistry } from '../lib/jobs.mjs';

test('빈 레지스트리 remainingCapacity = cap', () => {
  const r = new JobsRegistry({ capacityMax: 350 });
  assert.equal(r.remainingCapacity(), 350);
  assert.deepEqual(r.list(), []);
});

test('add → remaining 감소', () => {
  const r = new JobsRegistry({ capacityMax: 350 });
  r.add({ id: 'j1', publisherCount: 100, roomName: 'class-loadtest-1', startedAt: new Date(), pid: 111 });
  assert.equal(r.remainingCapacity(), 250);
  assert.equal(r.list().length, 1);
});

test('canFit 검증', () => {
  const r = new JobsRegistry({ capacityMax: 350 });
  r.add({ id: 'j1', publisherCount: 200, roomName: 'class-x', startedAt: new Date(), pid: 111 });
  assert.equal(r.canFit(150), true);
  assert.equal(r.canFit(151), false);
});

test('remove로 capacity 회수', () => {
  const r = new JobsRegistry({ capacityMax: 350 });
  r.add({ id: 'j1', publisherCount: 100, roomName: 'r', startedAt: new Date(), pid: 1 });
  r.remove('j1');
  assert.equal(r.remainingCapacity(), 350);
  assert.deepEqual(r.list(), []);
});

test('중복 add → 동일 id면 기존 반환, 다르면 throw', () => {
  const r = new JobsRegistry({ capacityMax: 350 });
  const job = { id: 'j1', publisherCount: 50, roomName: 'r', startedAt: new Date(), pid: 1 };
  r.add(job);
  assert.equal(r.add(job), false); // 멱등: 이미 있음 = false 반환 (재실행 안 함)
  assert.throws(() => r.add({ ...job, publisherCount: 99 }), /conflict/i);
});

test('snapshot에 elapsedSec 포함', () => {
  const r = new JobsRegistry({ capacityMax: 350 });
  const startedAt = new Date(Date.now() - 5000);
  r.add({ id: 'j1', publisherCount: 10, roomName: 'r', startedAt, pid: 1 });
  const snap = r.list()[0];
  assert.ok(snap.elapsedSec >= 4 && snap.elapsedSec <= 6);
});
```

- [ ] **Step 2: 실패 확인**

```bash
cd infra/loadtest/agent && node --test test/jobs.test.mjs
```
Expected: FAIL

- [ ] **Step 3: 구현**

`infra/loadtest/agent/lib/jobs.mjs`:
```js
export class JobsRegistry {
  constructor({ capacityMax }) {
    this.capacityMax = capacityMax;
    this.jobs = new Map(); // id → {id, publisherCount, roomName, startedAt, pid}
  }

  remainingCapacity() {
    let used = 0;
    for (const j of this.jobs.values()) used += j.publisherCount;
    return this.capacityMax - used;
  }

  canFit(publisherCount) {
    return this.remainingCapacity() >= publisherCount;
  }

  add(job) {
    const existing = this.jobs.get(job.id);
    if (existing) {
      if (existing.publisherCount !== job.publisherCount || existing.roomName !== job.roomName) {
        throw new Error(`conflict: job ${job.id} already exists with different params`);
      }
      return false; // 멱등: 이미 등록됨
    }
    this.jobs.set(job.id, job);
    return true;
  }

  remove(id) {
    return this.jobs.delete(id);
  }

  get(id) {
    return this.jobs.get(id);
  }

  list() {
    const now = Date.now();
    return [...this.jobs.values()].map((j) => ({
      ...j,
      elapsedSec: Math.floor((now - new Date(j.startedAt).getTime()) / 1000),
    }));
  }
}
```

- [ ] **Step 4: 통과 확인 + Commit**

```bash
cd infra/loadtest/agent && node --test test/jobs.test.mjs  # 6 PASS
cd /Users/likelion/Desktop/campfire
git add infra/loadtest/agent/lib/jobs.mjs infra/loadtest/agent/test/jobs.test.mjs
git commit -m "✨ feat(loadtest-agent): in-memory jobs registry + capacity math"
```

---

### Task A4: `lk perf` spawn 래퍼

**Files:**
- Create: `infra/loadtest/agent/lib/spawn-lk.mjs`

> spawn-lk는 real subprocess 의존이라 단위 테스트는 server.test.mjs에서 mock으로 다룬다. 본 task는 코드 구현만.

- [ ] **Step 1: 구현**

`infra/loadtest/agent/lib/spawn-lk.mjs`:
```js
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * lk perf load-test를 fork.
 * @param {object} opts
 * @param {string} opts.lkBin
 * @param {string} opts.url
 * @param {string} opts.apiKey
 * @param {string} opts.apiSecret
 * @param {string} opts.roomName
 * @param {number} opts.publisherCount
 * @param {boolean} opts.videoEnabled
 * @param {number} opts.durationSec
 * @param {string} opts.logDir
 * @param {string} opts.jobId
 * @returns {{pid: number, logPath: string, child: ChildProcess}}
 */
export function spawnLkPerf(opts) {
  mkdirSync(opts.logDir, { recursive: true });
  const logPath = join(opts.logDir, `${opts.jobId}.log`);
  const out = createWriteStream(logPath, { flags: 'a' });

  const args = [
    'perf', 'load-test',
    '--url', opts.url,
    '--api-key', opts.apiKey,
    '--api-secret', opts.apiSecret,
    '--room', opts.roomName,
    '--audio-publishers', String(opts.publisherCount),
    '--video-publishers', String(opts.videoEnabled ? opts.publisherCount : 0),
    '--subscribers', '0',
    '--duration', `${opts.durationSec}s`,
    '--num-per-second', '10',
    '--layout', 'grid',
    '--video-resolution', 'medium',
  ];

  out.write(`\n=== ${new Date().toISOString()} job=${opts.jobId} room=${opts.roomName} N=${opts.publisherCount} video=${opts.videoEnabled} duration=${opts.durationSec}s ===\n`);

  const child = spawn(opts.lkBin, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });
  child.stdout.pipe(out, { end: false });
  child.stderr.pipe(out, { end: false });
  child.on('close', (code, signal) => {
    out.write(`\n=== exit code=${code} signal=${signal} ts=${new Date().toISOString()} ===\n`);
    out.end();
  });

  return { pid: child.pid, logPath, child };
}
```

- [ ] **Step 2: Commit**

```bash
git add infra/loadtest/agent/lib/spawn-lk.mjs
git commit -m "✨ feat(loadtest-agent): lk perf spawn wrapper with log redirect"
```

---

### Task A5: HTTP 서버 — GET /status + 인증

**Files:**
- Create: `infra/loadtest/agent/server.mjs`
- Test: `infra/loadtest/agent/test/server.test.mjs`

- [ ] **Step 1: 실패 테스트 작성**

`infra/loadtest/agent/test/server.test.mjs`:
```js
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../server.mjs';

const SECRET = 'test-secret-123';
let agent;
let baseUrl;

before(async () => {
  agent = createAgent({
    botId: 'loadtest-test',
    secret: SECRET,
    capacityMax: 350,
    livekitUrl: 'wss://test',
    livekitApiKey: 'k',
    livekitApiSecret: 's',
    lkBin: '/bin/true',         // 단위 테스트에선 lk 미사용
    logDir: '/tmp/loadtest-agent-test',
    spawnImpl: () => ({ pid: 9999, logPath: '/tmp/x.log', child: { on: () => {}, kill: () => {} } }),
  });
  await new Promise((res) => agent.server.listen(0, res));
  const port = agent.server.address().port;
  baseUrl = `http://127.0.0.1:${port}`;
});

after(() => agent.server.close());

test('GET /status 인증 없으면 401', async () => {
  const res = await fetch(`${baseUrl}/status`);
  assert.equal(res.status, 401);
});

test('GET /status 인증 잘못 → 401', async () => {
  const res = await fetch(`${baseUrl}/status`, { headers: { Authorization: 'Bearer wrong' } });
  assert.equal(res.status, 401);
});

test('GET /status 인증 OK → 200 + capacityMax/runningJobs', async () => {
  const res = await fetch(`${baseUrl}/status`, { headers: { Authorization: `Bearer ${SECRET}` } });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.botId, 'loadtest-test');
  assert.equal(body.capacityMax, 350);
  assert.equal(body.remainingCapacity, 350);
  assert.deepEqual(body.runningJobs, []);
});
```

- [ ] **Step 2: 실패 확인**

```bash
cd infra/loadtest/agent && node --test test/server.test.mjs
```
Expected: FAIL

- [ ] **Step 3: server.mjs 초안 (status만)**

`infra/loadtest/agent/server.mjs`:
```js
import { createServer } from 'node:http';
import { JobsRegistry } from './lib/jobs.mjs';
import { verifyBearer } from './lib/auth.mjs';
import { spawnLkPerf } from './lib/spawn-lk.mjs';

export function createAgent(config) {
  const {
    botId,
    secret,
    capacityMax,
    livekitUrl,
    livekitApiKey,
    livekitApiSecret,
    lkBin,
    logDir,
    spawnImpl = spawnLkPerf,
  } = config;

  const registry = new JobsRegistry({ capacityMax });

  function authorize(req, res) {
    if (!verifyBearer(req.headers['authorization'], secret)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return false;
    }
    return true;
  }

  function sendJson(res, status, body) {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  }

  async function handleStatus(req, res) {
    sendJson(res, 200, {
      botId,
      capacityMax,
      remainingCapacity: registry.remainingCapacity(),
      runningJobs: registry.list().map((j) => ({
        id: j.id,
        roomName: j.roomName,
        publisherCount: j.publisherCount,
        startedAt: j.startedAt,
        elapsedSec: j.elapsedSec,
      })),
    });
  }

  const server = createServer(async (req, res) => {
    if (!authorize(req, res)) return;
    try {
      if (req.method === 'GET' && req.url === '/status') return handleStatus(req, res);
      sendJson(res, 404, { error: 'not_found' });
    } catch (err) {
      console.error('[agent] error', err);
      sendJson(res, 500, { error: 'internal', message: err.message });
    }
  });

  return { server, registry, config };
}

// CLI 실행 (systemd가 호출)
if (import.meta.url === `file://${process.argv[1]}`) {
  const required = ['AGENT_SECRET', 'LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'];
  for (const k of required) {
    if (!process.env[k]) { console.error(`missing env: ${k}`); process.exit(1); }
  }
  const agent = createAgent({
    botId: process.env.BOT_ID || 'unknown',
    secret: process.env.AGENT_SECRET,
    capacityMax: parseInt(process.env.CAPACITY_MAX || '350', 10),
    livekitUrl: process.env.LIVEKIT_URL,
    livekitApiKey: process.env.LIVEKIT_API_KEY,
    livekitApiSecret: process.env.LIVEKIT_API_SECRET,
    lkBin: process.env.LK_BIN || '/usr/local/bin/lk',
    logDir: process.env.LOG_DIR || '/home/ubuntu/loadtest/logs',
  });
  const port = parseInt(process.env.PORT || '8080', 10);
  agent.server.listen(port, () => console.log(`[agent] listening :${port}`));
}
```

- [ ] **Step 4: 통과 확인**

```bash
cd infra/loadtest/agent && node --test test/server.test.mjs  # 3 PASS
```

- [ ] **Step 5: Commit**

```bash
git add infra/loadtest/agent/server.mjs infra/loadtest/agent/test/server.test.mjs
git commit -m "✨ feat(loadtest-agent): GET /status with bearer auth"
```

---

### Task A6: POST /jobs — fork + capacity 검증

**Files:**
- Modify: `infra/loadtest/agent/server.mjs`
- Modify: `infra/loadtest/agent/test/server.test.mjs`

- [ ] **Step 1: 추가 테스트**

`server.test.mjs` 하단에 추가:
```js
async function postJob(body, secret = SECRET) {
  return fetch(`${baseUrl}/jobs`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('POST /jobs 정상 → 200 started + pid', async () => {
  const res = await postJob({
    id: 'job-A',
    roomName: 'class-loadtest-1',
    publisherCount: 50,
    videoEnabled: true,
    durationSec: 60,
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'started');
  assert.equal(body.pid, 9999);
});

test('POST /jobs 두 번째 호출 → capacity 차감 확인', async () => {
  const r = await fetch(`${baseUrl}/status`, { headers: { Authorization: `Bearer ${SECRET}` } });
  const body = await r.json();
  assert.equal(body.remainingCapacity, 300); // 350 - 50 (job-A)
  assert.equal(body.runningJobs.length, 1);
});

test('POST /jobs capacity 초과 → 409', async () => {
  const res = await postJob({
    id: 'job-B', roomName: 'class-loadtest-2', publisherCount: 400, videoEnabled: true, durationSec: 60,
  });
  assert.equal(res.status, 409);
  const body = await res.json();
  assert.equal(body.error, 'capacity_exceeded');
  assert.equal(body.remaining, 300);
});

test('POST /jobs 동일 id 멱등 → 200 already', async () => {
  const res = await postJob({
    id: 'job-A', roomName: 'class-loadtest-1', publisherCount: 50, videoEnabled: true, durationSec: 60,
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'already');
});

test('POST /jobs 검증 실패 — publisherCount 누락 → 400', async () => {
  const res = await postJob({ id: 'job-C', roomName: 'r', videoEnabled: true, durationSec: 60 });
  assert.equal(res.status, 400);
});
```

- [ ] **Step 2: 실패 확인 → 구현 추가**

`server.mjs`의 `createServer` 핸들러 위에 `handlePostJobs` 추가, 라우터에 연결:

```js
function readBody(req) {
  return new Promise((resolve, reject) => {
    let buf = '';
    req.on('data', (c) => { buf += c; });
    req.on('end', () => {
      try { resolve(buf ? JSON.parse(buf) : {}); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

async function handlePostJobs(req, res) {
  const body = await readBody(req);
  const { id, roomName, publisherCount, videoEnabled, durationSec } = body;
  if (!id || !roomName || !Number.isInteger(publisherCount) || publisherCount < 1
      || typeof videoEnabled !== 'boolean' || !Number.isInteger(durationSec) || durationSec < 1) {
    return sendJson(res, 400, { error: 'invalid_body' });
  }
  const existing = registry.get(id);
  if (existing) {
    return sendJson(res, 200, { status: 'already', pid: existing.pid, logPath: existing.logPath });
  }
  if (!registry.canFit(publisherCount)) {
    return sendJson(res, 409, { error: 'capacity_exceeded', remaining: registry.remainingCapacity() });
  }
  const spawned = spawnImpl({
    lkBin, url: livekitUrl, apiKey: livekitApiKey, apiSecret: livekitApiSecret,
    roomName, publisherCount, videoEnabled, durationSec, logDir, jobId: id,
  });
  const startedAt = new Date();
  registry.add({ id, publisherCount, roomName, startedAt, pid: spawned.pid, logPath: spawned.logPath });
  spawned.child.on('close', () => registry.remove(id));
  sendJson(res, 200, { status: 'started', pid: spawned.pid, logPath: spawned.logPath });
}
```

라우터에 추가:
```js
if (req.method === 'POST' && req.url === '/jobs') return handlePostJobs(req, res);
```

- [ ] **Step 3: 통과 확인 + Commit**

```bash
cd infra/loadtest/agent && node --test test/server.test.mjs  # 8 PASS
cd /Users/likelion/Desktop/campfire
git add infra/loadtest/agent/server.mjs infra/loadtest/agent/test/server.test.mjs
git commit -m "✨ feat(loadtest-agent): POST /jobs with capacity check and idempotency"
```

---

### Task A7: DELETE /jobs/:id

**Files:**
- Modify: `infra/loadtest/agent/server.mjs`
- Modify: `infra/loadtest/agent/test/server.test.mjs`

- [ ] **Step 1: 추가 테스트**

```js
test('DELETE /jobs/:id 존재 → 200', async () => {
  const res = await fetch(`${baseUrl}/jobs/job-A`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${SECRET}` },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'stopped');
});

test('DELETE /jobs/:id 없음 → 404', async () => {
  const res = await fetch(`${baseUrl}/jobs/no-such`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${SECRET}` },
  });
  assert.equal(res.status, 404);
});
```

테스트 setup에서 mock spawn이 `child`에 `kill: () => {}`를 갖도록 한 점 확인.

- [ ] **Step 2: 구현 추가**

`server.mjs` 라우터에 추가:
```js
const deleteMatch = req.url.match(/^\/jobs\/([^\/]+)$/);
if (req.method === 'DELETE' && deleteMatch) {
  const jobId = deleteMatch[1];
  const job = registry.get(jobId);
  if (!job) return sendJson(res, 404, { error: 'not_found' });
  try { process.kill(job.pid, 'SIGTERM'); } catch (e) { /* already dead */ }
  // 5s 후 SIGKILL 보장
  setTimeout(() => {
    try { process.kill(job.pid, 'SIGKILL'); } catch (e) { /* */ }
  }, 5000);
  registry.remove(jobId);
  return sendJson(res, 200, { status: 'stopped' });
}
```

> 단위 테스트에선 mock pid=9999. `process.kill(9999, ...)`은 실제 PID에 신호 보내려고 시도하니, test에서는 `os.kill` mock 가능하지만 단순화를 위해 try/catch로 ESRCH 흡수. 검증은 registry에서 제거됐는지로 충분.

테스트가 process.kill로 실패할 수 있으므로 try/catch가 ESRCH를 흡수해야 함 — 코드에 이미 반영됨.

- [ ] **Step 3: 통과 확인 + Commit**

```bash
cd infra/loadtest/agent && node --test test/server.test.mjs  # 10 PASS
cd /Users/likelion/Desktop/campfire
git add infra/loadtest/agent/server.mjs infra/loadtest/agent/test/server.test.mjs
git commit -m "✨ feat(loadtest-agent): DELETE /jobs/:id with SIGTERM"
```

---

### Task A8: GET /jobs/:id/log (tail)

**Files:**
- Modify: `infra/loadtest/agent/server.mjs`

> 로그 파일 tail. 단위 테스트는 임시 파일 생성으로 검증.

- [ ] **Step 1: 추가 테스트**

`server.test.mjs` 하단 추가:
```js
import { writeFileSync, mkdirSync } from 'node:fs';

test('GET /jobs/:id/log 파일 없음 → 404', async () => {
  const res = await fetch(`${baseUrl}/jobs/no-log/log`, {
    headers: { Authorization: `Bearer ${SECRET}` },
  });
  assert.equal(res.status, 404);
});

test('GET /jobs/:id/log tail=2 → 마지막 2줄', async () => {
  mkdirSync('/tmp/loadtest-agent-test', { recursive: true });
  writeFileSync('/tmp/loadtest-agent-test/log-A.log', 'L1\nL2\nL3\nL4\nL5\n');
  const res = await fetch(`${baseUrl}/jobs/log-A/log?tail=2`, {
    headers: { Authorization: `Bearer ${SECRET}` },
  });
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.equal(text.trim(), 'L4\nL5');
});
```

- [ ] **Step 2: 구현 추가**

```js
import { existsSync, readFileSync } from 'node:fs';
// ...라우터에 추가:
const logMatch = req.url.match(/^\/jobs\/([^\/]+)\/log(?:\?tail=(\d+))?$/);
if (req.method === 'GET' && logMatch) {
  const jobId = logMatch[1];
  const tail = parseInt(logMatch[2] || '200', 10);
  const path = `${logDir}/${jobId}.log`;
  if (!existsSync(path)) return sendJson(res, 404, { error: 'log_not_found' });
  const text = readFileSync(path, 'utf8');
  const lines = text.split('\n');
  const slice = lines.slice(Math.max(0, lines.length - tail - 1));
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(slice.join('\n'));
  return;
}
```

- [ ] **Step 3: 통과 확인 + Commit**

```bash
cd infra/loadtest/agent && node --test test/server.test.mjs  # 12 PASS
cd /Users/likelion/Desktop/campfire
git add infra/loadtest/agent/server.mjs infra/loadtest/agent/test/server.test.mjs
git commit -m "✨ feat(loadtest-agent): GET /jobs/:id/log tail"
```

---

### Task A9: systemd unit + README

**Files:**
- Create: `infra/loadtest/agent/systemd/loadtest-agent.service`
- Create: `infra/loadtest/agent/README.md`

- [ ] **Step 1: systemd unit**

`infra/loadtest/agent/systemd/loadtest-agent.service`:
```
[Unit]
Description=Campfire loadtest agent
After=network-online.target

[Service]
Type=simple
User=ubuntu
WorkingDirectory=/home/ubuntu/loadtest/agent
EnvironmentFile=/home/ubuntu/loadtest/.env.loadtest-agent
ExecStart=/home/ubuntu/.nvm/versions/node/v20.18.0/bin/node /home/ubuntu/loadtest/agent/server.mjs
Restart=on-failure
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
```

- [ ] **Step 2: README 배포 절차**

`infra/loadtest/agent/README.md`:
```markdown
# loadtest-agent

Generator VM에 배포되는 HTTP daemon. Admin이 부하 테스트 job을 fork·관리.

## 로컬 개발

```bash
cd infra/loadtest/agent
node --test test/   # 단위 테스트
```

## VM 배포 (수동, 한 번)

### 1. Node 20 설치

```bash
ssh ubuntu@<BOT_IP>
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.0/install.sh | bash
source ~/.nvm/nvm.sh
nvm install 20
node -v  # v20.x
```

### 2. agent 코드 복사

본인 mac에서:
```bash
scp -r infra/loadtest/agent ubuntu@<BOT_IP>:/home/ubuntu/loadtest/
```

### 3. `.env.loadtest-agent` 작성 (각 봇마다)

```bash
ssh ubuntu@<BOT_IP> 'cat > /home/ubuntu/loadtest/.env.loadtest-agent <<EOF
BOT_ID=loadtest-1
PORT=8080
CAPACITY_MAX=350
AGENT_SECRET=<24-byte hex, 4대 모두 동일>
LIVEKIT_URL=wss://152.70.246.166/livekit/
LIVEKIT_API_KEY=campfire_xxx
LIVEKIT_API_SECRET=xxx
LK_BIN=/usr/local/bin/lk
LOG_DIR=/home/ubuntu/loadtest/logs
EOF
chmod 600 /home/ubuntu/loadtest/.env.loadtest-agent'
```

### 4. systemd 설치 + 시작

```bash
ssh ubuntu@<BOT_IP> 'sudo cp /home/ubuntu/loadtest/agent/systemd/loadtest-agent.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now loadtest-agent
sudo systemctl status loadtest-agent'
```

### 5. 헬스 체크

```bash
curl -H "Authorization: Bearer <AGENT_SECRET>" http://<BOT_IP>:8080/status
# → {"botId":"loadtest-1","capacityMax":350,"remainingCapacity":350,"runningJobs":[]}
```

### 6. 방화벽 / OCI Security List

봇 → web-1 외부 인입 8080은 단기엔 0.0.0.0/0 + bearer token. 향후 web-1 source IP만 허용 (design doc §15).

## API

| 메서드 | 경로 | 동작 |
|---|---|---|
| GET | `/status` | botId, capacityMax, remainingCapacity, runningJobs |
| POST | `/jobs` | `{id, roomName, publisherCount, videoEnabled, durationSec}` |
| DELETE | `/jobs/:id` | SIGTERM (+5s 후 SIGKILL) |
| GET | `/jobs/:id/log?tail=200` | 로그 마지막 N줄 (text/plain) |

모든 호출에 `Authorization: Bearer <AGENT_SECRET>` 필요.
```

- [ ] **Step 3: Commit**

```bash
git add infra/loadtest/agent/systemd infra/loadtest/agent/README.md
git commit -m "📝 docs(loadtest-agent): systemd unit + deployment runbook"
```

---

### Task A10: lint·typecheck·전체 테스트

> 모노레포 verify를 깨뜨리지 않는지 확인. agent는 workspace 외부라 별도로만 검증.

- [ ] **Step 1: 모노레포 verify**

```bash
cd /Users/likelion/Desktop/campfire
pnpm verify
```
Expected: 0 exit (agent 변경은 workspace 외부라 영향 없음)

- [ ] **Step 2: agent 자체 테스트 full run**

```bash
cd infra/loadtest/agent && npm test
```
Expected: all PASS (auth 5 + jobs 6 + server 12 = 23개)

---

### Task A11: 기존 봇 1대(loadtest-1)에 실 배포 + smoke

> 코드 변경 없음. README §1~5 절차로 ssh ubuntu@130.162.141.243에 배포.

- [ ] **Step 1: AGENT_SECRET 생성**

```bash
openssl rand -hex 24
# 출력 값을 어딘가 메모 — 4대 모두 동일 값 사용
```

- [ ] **Step 2: README §1~5 절차 그대로 실행 (loadtest-1, IP 130.162.141.243)**

- [ ] **Step 3: smoke — POST /jobs로 30초짜리 dry-run**

```bash
SECRET=<AGENT_SECRET>
curl -X POST -H "Authorization: Bearer $SECRET" -H 'Content-Type: application/json' \
  -d '{"id":"smoke-1","roomName":"class-loadtest-1","publisherCount":3,"videoEnabled":false,"durationSec":30}' \
  http://130.162.141.243:8080/jobs
# → {"status":"started","pid":...}

# 5초 후 상태
curl -H "Authorization: Bearer $SECRET" http://130.162.141.243:8080/status
# → runningJobs에 smoke-1 포함, remainingCapacity 347

# 로그
curl -H "Authorization: Bearer $SECRET" http://130.162.141.243:8080/jobs/smoke-1/log
# → lk perf 출력

# 30초 후 자동 종료 확인
sleep 35
curl -H "Authorization: Bearer $SECRET" http://130.162.141.243:8080/status
# → remainingCapacity 350, runningJobs 빈 배열
```

- [ ] **Step 4: ESCALATION/WORKLOG 갱신**

`WORKLOG.md`에 "2026-05-21: loadtest-agent Phase A 완료, loadtest-1 배포 smoke OK" 1줄.

---

# Phase B — Prisma 스키마 + seed

### Task B1: LoadtestBot 모델 추가

**Files:**
- Modify: `prisma/schema.prisma`

- [ ] **Step 1: 기존 model 끝부분 위치 찾기**

```bash
tail -30 prisma/schema.prisma
```

- [ ] **Step 2: schema.prisma 하단에 model 추가**

```prisma
model LoadtestBot {
  id           String   @id
  name         String
  publicIp     String   @map("public_ip")
  privateIp    String?  @map("private_ip")
  agentPort    Int      @default(8080) @map("agent_port")
  capacityMax  Int      @default(350) @map("capacity_max")
  enabled      Boolean  @default(true)
  notes        String?  @db.Text
  createdAt    DateTime @default(now()) @map("created_at")
  updatedAt    DateTime @updatedAt @map("updated_at")

  jobs         LoadtestJob[]

  @@map("loadtest_bots")
}
```

- [ ] **Step 3: 잠시 검증 보류 — Task B2에서 LoadtestJob까지 추가 후 한 번에 migrate**

---

### Task B2: LoadtestJob 모델 + enums

**Files:**
- Modify: `prisma/schema.prisma`

- [ ] **Step 1: enum + model 추가**

```prisma
enum LoadtestJobKind {
  CLASSROOM
  VOICE
}

enum LoadtestJobStatus {
  PENDING
  RUNNING
  COMPLETED
  FAILED
  STOPPED
}

model LoadtestJob {
  id                String              @id @default(cuid())
  botId             String              @map("bot_id")
  kind              LoadtestJobKind
  targetId          String              @map("target_id")
  roomName          String              @map("room_name")
  publisherCount    Int                 @map("publisher_count")
  videoEnabled      Boolean             @default(true) @map("video_enabled")
  durationSec       Int                 @map("duration_sec")
  status            LoadtestJobStatus   @default(PENDING)
  startedAt         DateTime?           @map("started_at")
  endedAt           DateTime?           @map("ended_at")
  agentPid          Int?                @map("agent_pid")
  errorMessage      String?             @map("error_message") @db.Text
  createdBy         String              @map("created_by")
  createdAt         DateTime            @default(now()) @map("created_at")
  updatedAt         DateTime            @updatedAt @map("updated_at")

  bot               LoadtestBot         @relation(fields: [botId], references: [id])

  @@index([botId, status])
  @@index([createdAt])
  @@map("loadtest_jobs")
}
```

- [ ] **Step 2: migration 생성**

```bash
pnpm prisma migrate dev --name add_loadtest_bots_and_jobs
```
Expected: 신규 마이그레이션 파일 `prisma/migrations/<ts>_add_loadtest_bots_and_jobs/migration.sql` 생성, 적용 성공

- [ ] **Step 3: prisma client 재생성 확인**

```bash
pnpm prisma generate
```

- [ ] **Step 4: lint·typecheck**

```bash
pnpm typecheck
```
Expected: 0 errors

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/migrations/
git commit -m "✨ feat(prisma): add LoadtestBot + LoadtestJob models (Tier 2 non-destructive)"
```

---

### Task B3: 봇 4대 seed 스크립트

**Files:**
- Create: `prisma/seed-loadtest-bots.ts`

- [ ] **Step 1: 작성**

```ts
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const BOTS = [
  { id: 'loadtest-1', name: 'loadtest-1 (기존)', publicIp: '130.162.141.243' },
  { id: 'loadtest-2', name: 'loadtest-2',        publicIp: '217.142.146.128' },
  { id: 'loadtest-3', name: 'loadtest-3',        publicIp: '132.145.85.248'  },
  { id: 'loadtest-4', name: 'loadtest-4',        publicIp: '193.122.99.124'  },
];

async function main() {
  for (const b of BOTS) {
    await prisma.loadtestBot.upsert({
      where: { id: b.id },
      update: { name: b.name, publicIp: b.publicIp },
      create: { id: b.id, name: b.name, publicIp: b.publicIp, capacityMax: 350, enabled: true },
    });
    console.log(`[seed-loadtest-bots] ✓ ${b.id} ${b.publicIp}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
```

- [ ] **Step 2: 실행**

```bash
pnpm tsx prisma/seed-loadtest-bots.ts
```
Expected: 4줄 ✓ 출력

- [ ] **Step 3: DB 확인**

```bash
pnpm prisma studio  # 또는
psql $DATABASE_URL -c 'SELECT id, public_ip, capacity_max, enabled FROM loadtest_bots ORDER BY id;'
```

- [ ] **Step 4: Commit**

```bash
git add prisma/seed-loadtest-bots.ts
git commit -m "🌱 feat(prisma): seed 4 loadtest bots with IPs"
```

---

### Task B4: voice channel seed

**Files:**
- Create: `prisma/seed-loadtest-voice-channels.ts`

- [ ] **Step 1: 작성**

```ts
/**
 * 부하 테스트용 음성채널 seed.
 * - `Channel` 모델에 type=VOICE로 `voice-loadtest-1` ~ `voice-loadtest-N` 생성
 * - classId는 기존 `loadtest-1` 클래스(seed-loadtest-classes.ts로 생성)에 묶음
 * - 운영자(OPERATOR_EMAIL)을 ChannelMember로 등록
 */
import { PrismaClient, ChannelType } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const operatorEmail = process.env.OPERATOR_EMAIL;
  if (!operatorEmail) throw new Error('OPERATOR_EMAIL 필수 (예: axp12@likelion.net)');

  const n = parseInt(process.env.N_VOICE ?? '5', 10);
  if (!Number.isFinite(n) || n < 1 || n > 20) throw new Error(`N_VOICE 1..20 (got: ${process.env.N_VOICE})`);

  const operator = await prisma.user.findUnique({ where: { email: operatorEmail } });
  if (!operator) throw new Error(`운영자 계정 없음: ${operatorEmail}`);

  const parentClassId = 'loadtest-1';
  const parentClass = await prisma.class.findUnique({ where: { id: parentClassId } });
  if (!parentClass) throw new Error(`상위 클래스 ${parentClassId} 없음. seed-loadtest-classes.ts 먼저 실행`);

  for (let i = 1; i <= n; i += 1) {
    const channelId = `voice-loadtest-${i}`;
    await prisma.channel.upsert({
      where: { id: channelId },
      update: { name: `부하테스트 음성 ${i}`, type: ChannelType.VOICE, classId: parentClassId },
      create: { id: channelId, name: `부하테스트 음성 ${i}`, type: ChannelType.VOICE, classId: parentClassId },
    });
    await prisma.channelMember.upsert({
      where: { channelId_userId: { channelId, userId: operator.id } },
      update: {},
      create: { channelId, userId: operator.id },
    });
    console.log(`[seed-loadtest-voice-channels] ✓ ${channelId}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
```

- [ ] **Step 2: 실행**

```bash
OPERATOR_EMAIL=axp12@likelion.net N_VOICE=5 pnpm tsx prisma/seed-loadtest-voice-channels.ts
```
Expected: 5줄 ✓

- [ ] **Step 3: Commit**

```bash
git add prisma/seed-loadtest-voice-channels.ts
git commit -m "🌱 feat(prisma): seed voice-loadtest-* channels for loadtest"
```

---

# Phase C — Admin API

### Task C1: agent client helper

**Files:**
- Create: `apps/admin/src/lib/loadtest-agent-client.ts`
- Create: `apps/admin/src/lib/loadtest-agent-client.test.ts`

- [ ] **Step 1: 실패 테스트**

`apps/admin/src/lib/loadtest-agent-client.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { agentGetStatus, agentPostJob, agentDeleteJob, agentGetLog } from './loadtest-agent-client';

const bot = { id: 'loadtest-1', publicIp: '1.2.3.4', agentPort: 8080 };
const SECRET = 'test-secret';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});

describe('agent client', () => {
  it('getStatus → URL/header 검증', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      new Response(JSON.stringify({ botId: 'loadtest-1', capacityMax: 350, remainingCapacity: 350, runningJobs: [] }), { status: 200 }),
    );
    const r = await agentGetStatus(bot, SECRET);
    expect(r.botId).toBe('loadtest-1');
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call[0]).toBe('http://1.2.3.4:8080/status');
    expect(call[1].headers.Authorization).toBe('Bearer test-secret');
  });

  it('postJob → body 검증', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      new Response(JSON.stringify({ status: 'started', pid: 1 }), { status: 200 }),
    );
    await agentPostJob(bot, SECRET, { id: 'j1', roomName: 'r', publisherCount: 10, videoEnabled: true, durationSec: 60 });
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call[1].method).toBe('POST');
    expect(JSON.parse(call[1].body).publisherCount).toBe(10);
  });

  it('getStatus 401 → throw AgentAuthError', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(new Response('{}', { status: 401 }));
    await expect(agentGetStatus(bot, SECRET)).rejects.toThrow(/agent_unauthorized/);
  });

  it('postJob 409 → AgentCapacityError', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      new Response(JSON.stringify({ error: 'capacity_exceeded', remaining: 50 }), { status: 409 }),
    );
    await expect(
      agentPostJob(bot, SECRET, { id: 'j1', roomName: 'r', publisherCount: 100, videoEnabled: true, durationSec: 60 }),
    ).rejects.toThrow(/capacity_exceeded/);
  });

  it('deleteJob 404 → AgentNotFoundError', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(new Response('{}', { status: 404 }));
    await expect(agentDeleteJob(bot, SECRET, 'nope')).rejects.toThrow(/not_found/);
  });

  it('getLog → text 반환', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(new Response('hello\nlog', { status: 200 }));
    const text = await agentGetLog(bot, SECRET, 'j1', 100);
    expect(text).toBe('hello\nlog');
  });
});
```

- [ ] **Step 2: 실패 확인**

```bash
pnpm --filter @campfire/admin test loadtest-agent-client
```
Expected: FAIL (모듈 없음)

- [ ] **Step 3: 구현**

`apps/admin/src/lib/loadtest-agent-client.ts`:
```ts
type Bot = { id: string; publicIp: string; agentPort: number };

export class AgentError extends Error {
  constructor(public code: string, message?: string) { super(message ?? code); }
}

function baseUrl(bot: Bot) {
  return `http://${bot.publicIp}:${bot.agentPort}`;
}

async function call<T = unknown>(bot: Bot, secret: string, path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; body: T | null; text: string }> {
  const res = await fetch(`${baseUrl(bot)}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${secret}`, ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(5000),
  });
  const text = await res.text();
  let body: T | null = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* */ }
  return { ok: res.ok, status: res.status, body, text };
}

export interface AgentStatus {
  botId: string;
  capacityMax: number;
  remainingCapacity: number;
  runningJobs: Array<{ id: string; roomName: string; publisherCount: number; startedAt: string; elapsedSec: number }>;
}

export async function agentGetStatus(bot: Bot, secret: string): Promise<AgentStatus> {
  const r = await call<AgentStatus>(bot, secret, '/status');
  if (r.status === 401) throw new AgentError('agent_unauthorized');
  if (!r.ok || !r.body) throw new AgentError('agent_failed', `status ${r.status}`);
  return r.body;
}

export interface AgentJobInput {
  id: string;
  roomName: string;
  publisherCount: number;
  videoEnabled: boolean;
  durationSec: number;
}

export async function agentPostJob(bot: Bot, secret: string, job: AgentJobInput): Promise<{ pid: number }> {
  const r = await call<{ status: string; pid: number; remaining?: number }>(bot, secret, '/jobs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(job),
  });
  if (r.status === 401) throw new AgentError('agent_unauthorized');
  if (r.status === 409) throw new AgentError('capacity_exceeded', `remaining=${r.body?.remaining}`);
  if (!r.ok || !r.body) throw new AgentError('agent_failed', `status ${r.status}`);
  return { pid: r.body.pid };
}

export async function agentDeleteJob(bot: Bot, secret: string, jobId: string): Promise<void> {
  const r = await call(bot, secret, `/jobs/${encodeURIComponent(jobId)}`, { method: 'DELETE' });
  if (r.status === 401) throw new AgentError('agent_unauthorized');
  if (r.status === 404) throw new AgentError('not_found');
  if (!r.ok) throw new AgentError('agent_failed', `status ${r.status}`);
}

export async function agentGetLog(bot: Bot, secret: string, jobId: string, tail = 200): Promise<string> {
  const r = await call(bot, secret, `/jobs/${encodeURIComponent(jobId)}/log?tail=${tail}`);
  if (r.status === 401) throw new AgentError('agent_unauthorized');
  if (r.status === 404) throw new AgentError('not_found');
  if (!r.ok) throw new AgentError('agent_failed', `status ${r.status}`);
  return r.text;
}
```

- [ ] **Step 4: 통과 + Commit**

```bash
pnpm --filter @campfire/admin test loadtest-agent-client  # 6 PASS
git add apps/admin/src/lib/loadtest-agent-client.ts apps/admin/src/lib/loadtest-agent-client.test.ts
git commit -m "✨ feat(admin): loadtest agent HTTP client"
```

---

### Task C2: GET /api/v1/admin/loadtest/bots

**Files:**
- Create: `apps/admin/src/app/api/v1/admin/loadtest/bots/route.ts`
- Create: `apps/admin/src/app/api/v1/admin/loadtest/bots/route.test.ts`

- [ ] **Step 1: 테스트**

`route.test.ts`:
```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ prisma: { loadtestBot: { findMany: vi.fn() } } }));
vi.mock('@/lib/loadtest-agent-client', () => ({
  agentGetStatus: vi.fn(),
  AgentError: class extends Error {},
}));

import { GET } from './route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { agentGetStatus } from '@/lib/loadtest-agent-client';

beforeEach(() => {
  vi.clearAllMocks();
  process.env.LOADTEST_AGENT_SECRET = 'test-secret';
});

describe('GET /api/v1/admin/loadtest/bots', () => {
  it('비ADMIN → 403', async () => {
    (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { role: 'USER' } });
    const res = await GET({} as never);
    expect(res.status).toBe(403);
  });

  it('ADMIN + 봇 2대 + 한 봇 agent down → 1대 정상 + 1대 status=down', async () => {
    (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { role: 'ADMIN' } });
    (prisma.loadtestBot.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 'loadtest-1', name: 'l1', publicIp: '1.1.1.1', agentPort: 8080, capacityMax: 350, enabled: true },
      { id: 'loadtest-2', name: 'l2', publicIp: '2.2.2.2', agentPort: 8080, capacityMax: 350, enabled: true },
    ]);
    (agentGetStatus as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ botId: 'loadtest-1', capacityMax: 350, remainingCapacity: 300, runningJobs: [] })
      .mockRejectedValueOnce(new Error('connect timeout'));
    const res = await GET({} as never);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.bots).toHaveLength(2);
    expect(data.bots[0]).toMatchObject({ id: 'loadtest-1', online: true, remainingCapacity: 300 });
    expect(data.bots[1]).toMatchObject({ id: 'loadtest-2', online: false, remainingCapacity: 0 });
  });
});
```

- [ ] **Step 2: 실패 확인 → 구현**

`route.ts`:
```ts
import { NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { agentGetStatus, AgentError } from '@/lib/loadtest-agent-client';

export const GET = withErrorHandler(async () => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN', message: 'Admin only' } }, { status: 403 });
  }

  const secret = process.env.LOADTEST_AGENT_SECRET;
  if (!secret) {
    return NextResponse.json({ error: { code: 'CONFIG', message: 'LOADTEST_AGENT_SECRET unset' } }, { status: 503 });
  }

  const rows = await prisma.loadtestBot.findMany({ orderBy: { id: 'asc' } });
  const bots = await Promise.all(rows.map(async (b) => {
    if (!b.enabled) {
      return { ...b, online: false, remainingCapacity: 0, runningJobs: [] as Array<unknown> };
    }
    try {
      const status = await agentGetStatus(
        { id: b.id, publicIp: b.publicIp, agentPort: b.agentPort },
        secret,
      );
      return { ...b, online: true, remainingCapacity: status.remainingCapacity, runningJobs: status.runningJobs };
    } catch (err) {
      return { ...b, online: false, remainingCapacity: 0, runningJobs: [], offlineReason: err instanceof AgentError ? err.code : String(err) };
    }
  }));

  return NextResponse.json({ bots });
});
```

- [ ] **Step 3: 통과 + Commit**

```bash
pnpm --filter @campfire/admin test loadtest/bots  # 2 PASS
git add apps/admin/src/app/api/v1/admin/loadtest/bots/
git commit -m "✨ feat(admin): GET /loadtest/bots merge DB + agent status"
```

---

### Task C3: GET /api/v1/admin/loadtest/targets

**Files:**
- Create: `apps/admin/src/app/api/v1/admin/loadtest/targets/route.ts`
- Create: `apps/admin/src/app/api/v1/admin/loadtest/targets/route.test.ts`

- [ ] **Step 1: 테스트**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    class: { findMany: vi.fn() },
    channel: { findMany: vi.fn() },
  },
}));

import { GET } from './route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

beforeEach(() => vi.clearAllMocks());

describe('GET /loadtest/targets', () => {
  it('kind=CLASSROOM → loadtest-* class 목록', async () => {
    (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { role: 'ADMIN' } });
    (prisma.class.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 'loadtest-1', name: '부하테스트 룸 1' },
      { id: 'loadtest-2', name: '부하테스트 룸 2' },
    ]);
    const url = new URL('http://x/api?kind=CLASSROOM');
    const res = await GET({ nextUrl: url } as never);
    const data = await res.json();
    expect(data.targets).toHaveLength(2);
    expect(data.targets[0].id).toBe('loadtest-1');
  });

  it('kind=VOICE → voice-loadtest-* channel 목록', async () => {
    (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { role: 'ADMIN' } });
    (prisma.channel.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 'voice-loadtest-1', name: '부하테스트 음성 1' },
    ]);
    const url = new URL('http://x/api?kind=VOICE');
    const res = await GET({ nextUrl: url } as never);
    const data = await res.json();
    expect(data.targets[0].id).toBe('voice-loadtest-1');
  });

  it('kind 이상 → 400', async () => {
    (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { role: 'ADMIN' } });
    const url = new URL('http://x/api?kind=XYZ');
    const res = await GET({ nextUrl: url } as never);
    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: 구현**

```ts
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';

export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN' } }, { status: 403 });
  }
  const kind = req.nextUrl.searchParams.get('kind');

  if (kind === 'CLASSROOM') {
    const rows = await prisma.class.findMany({
      where: { id: { startsWith: 'loadtest-' } },
      orderBy: { id: 'asc' },
      select: { id: true, name: true },
    });
    return NextResponse.json({ targets: rows });
  }
  if (kind === 'VOICE') {
    const rows = await prisma.channel.findMany({
      where: { id: { startsWith: 'voice-loadtest-' }, type: 'VOICE' },
      orderBy: { id: 'asc' },
      select: { id: true, name: true },
    });
    return NextResponse.json({ targets: rows });
  }
  return NextResponse.json({ error: { code: 'INVALID_KIND' } }, { status: 400 });
});
```

- [ ] **Step 3: 통과 + Commit**

```bash
pnpm --filter @campfire/admin test loadtest/targets
git add apps/admin/src/app/api/v1/admin/loadtest/targets/
git commit -m "✨ feat(admin): GET /loadtest/targets for classroom/voice picker"
```

---

### Task C4: POST /api/v1/admin/loadtest/jobs

**Files:**
- Create: `apps/admin/src/app/api/v1/admin/loadtest/jobs/route.ts`
- Create: `apps/admin/src/app/api/v1/admin/loadtest/jobs/route.test.ts`

- [ ] **Step 1: 테스트**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    loadtestBot: { findUnique: vi.fn() },
    class: { findUnique: vi.fn() },
    channel: { findUnique: vi.fn() },
    loadtestJob: { create: vi.fn(), update: vi.fn(), findMany: vi.fn() },
  },
}));
vi.mock('@/lib/loadtest-agent-client', () => ({
  agentPostJob: vi.fn(),
  AgentError: class extends Error { constructor(public code: string, m?: string) { super(m ?? code); } },
}));

import { POST, GET } from './route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { agentPostJob } from '@/lib/loadtest-agent-client';

beforeEach(() => {
  vi.clearAllMocks();
  process.env.LOADTEST_AGENT_SECRET = 'sec';
  (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } });
});

function req(body: unknown) {
  return new Request('http://x/api', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) as never;
}

describe('POST /loadtest/jobs', () => {
  it('CLASSROOM 정상 → 201 + room=class-{id}', async () => {
    (prisma.loadtestBot.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'loadtest-1', publicIp: '1.1.1.1', agentPort: 8080, enabled: true });
    (prisma.class.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'loadtest-1' });
    (prisma.loadtestJob.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'cuid1', roomName: 'class-loadtest-1' });
    (agentPostJob as ReturnType<typeof vi.fn>).mockResolvedValue({ pid: 111 });
    (prisma.loadtestJob.update as ReturnType<typeof vi.fn>).mockResolvedValue({});
    const res = await POST(req({
      botId: 'loadtest-1', kind: 'CLASSROOM', targetId: 'loadtest-1',
      publisherCount: 50, videoEnabled: true, durationMin: 10,
    }));
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.job.roomName).toBe('class-loadtest-1');
    expect(agentPostJob).toHaveBeenCalledWith(expect.anything(), 'sec', expect.objectContaining({
      roomName: 'class-loadtest-1', publisherCount: 50, videoEnabled: true, durationSec: 600,
    }));
  });

  it('VOICE + videoEnabled=false → room=voice-{id}, video=false', async () => {
    (prisma.loadtestBot.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'loadtest-2', publicIp: '2', agentPort: 8080, enabled: true });
    (prisma.channel.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'voice-loadtest-1', type: 'VOICE' });
    (prisma.loadtestJob.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'cuid2', roomName: 'voice-voice-loadtest-1' });
    (agentPostJob as ReturnType<typeof vi.fn>).mockResolvedValue({ pid: 222 });
    (prisma.loadtestJob.update as ReturnType<typeof vi.fn>).mockResolvedValue({});
    const res = await POST(req({
      botId: 'loadtest-2', kind: 'VOICE', targetId: 'voice-loadtest-1',
      publisherCount: 30, videoEnabled: false, durationMin: 5,
    }));
    expect(res.status).toBe(201);
    expect(agentPostJob).toHaveBeenCalledWith(expect.anything(), 'sec', expect.objectContaining({
      roomName: 'voice-voice-loadtest-1', videoEnabled: false, durationSec: 300,
    }));
  });

  it('잘못된 schema → 400', async () => {
    const res = await POST(req({ botId: 'x', kind: 'CLASSROOM', targetId: 'y', publisherCount: 0, videoEnabled: true, durationMin: 10 }));
    expect(res.status).toBe(400);
  });

  it('봇 disabled → 400', async () => {
    (prisma.loadtestBot.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'loadtest-1', enabled: false });
    const res = await POST(req({ botId: 'loadtest-1', kind: 'CLASSROOM', targetId: 'loadtest-1', publisherCount: 10, videoEnabled: true, durationMin: 10 }));
    expect(res.status).toBe(400);
  });

  it('agent 409 → 409 + DB status=FAILED', async () => {
    (prisma.loadtestBot.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'loadtest-1', publicIp: '1', agentPort: 8080, enabled: true });
    (prisma.class.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'loadtest-1' });
    (prisma.loadtestJob.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'cuid3' });
    const { AgentError } = await import('@/lib/loadtest-agent-client');
    (agentPostJob as ReturnType<typeof vi.fn>).mockRejectedValue(new AgentError('capacity_exceeded'));
    (prisma.loadtestJob.update as ReturnType<typeof vi.fn>).mockResolvedValue({});
    const res = await POST(req({ botId: 'loadtest-1', kind: 'CLASSROOM', targetId: 'loadtest-1', publisherCount: 50, videoEnabled: true, durationMin: 10 }));
    expect(res.status).toBe(409);
    expect(prisma.loadtestJob.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'cuid3' },
      data: expect.objectContaining({ status: 'FAILED' }),
    }));
  });
});
```

- [ ] **Step 2: 구현**

```ts
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { logAudit } from '@/lib/audit';
import { agentPostJob, AgentError } from '@/lib/loadtest-agent-client';

const PostSchema = z.object({
  botId: z.string().min(1),
  kind: z.enum(['CLASSROOM', 'VOICE']),
  targetId: z.string().min(1),
  publisherCount: z.number().int().min(1).max(350),
  videoEnabled: z.boolean(),
  durationMin: z.number().int().min(1).max(120),
});

function roomNameOf(kind: 'CLASSROOM' | 'VOICE', targetId: string) {
  return kind === 'CLASSROOM' ? `class-${targetId}` : `voice-${targetId}`;
}

export const POST = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN' } }, { status: 403 });
  }
  const secret = process.env.LOADTEST_AGENT_SECRET;
  if (!secret) return NextResponse.json({ error: { code: 'CONFIG' } }, { status: 503 });

  const parsed = PostSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: { code: 'INVALID', issues: parsed.error.issues } }, { status: 400 });
  const input = parsed.data;
  // CLASSROOM은 항상 video ON (agent로 전달 시 강제)
  const videoEnabled = input.kind === 'CLASSROOM' ? true : input.videoEnabled;

  const bot = await prisma.loadtestBot.findUnique({ where: { id: input.botId } });
  if (!bot || !bot.enabled) return NextResponse.json({ error: { code: 'BOT_UNAVAILABLE' } }, { status: 400 });

  if (input.kind === 'CLASSROOM') {
    const cls = await prisma.class.findUnique({ where: { id: input.targetId }, select: { id: true } });
    if (!cls) return NextResponse.json({ error: { code: 'TARGET_NOT_FOUND' } }, { status: 400 });
  } else {
    const ch = await prisma.channel.findUnique({ where: { id: input.targetId }, select: { id: true, type: true } });
    if (!ch || ch.type !== 'VOICE') return NextResponse.json({ error: { code: 'TARGET_NOT_FOUND' } }, { status: 400 });
  }

  const roomName = roomNameOf(input.kind, input.targetId);
  const durationSec = input.durationMin * 60;

  const job = await prisma.loadtestJob.create({
    data: {
      botId: input.botId, kind: input.kind, targetId: input.targetId, roomName,
      publisherCount: input.publisherCount, videoEnabled, durationSec,
      status: 'PENDING', createdBy: session.user.id,
    },
  });

  try {
    const { pid } = await agentPostJob(
      { id: bot.id, publicIp: bot.publicIp, agentPort: bot.agentPort },
      secret,
      { id: job.id, roomName, publisherCount: input.publisherCount, videoEnabled, durationSec },
    );
    const updated = await prisma.loadtestJob.update({
      where: { id: job.id },
      data: { status: 'RUNNING', startedAt: new Date(), agentPid: pid },
    });
    await logAudit({ action: 'loadtest.job.start', actorId: session.user.id, target: job.id, metadata: { botId: bot.id, roomName, publisherCount: input.publisherCount } }).catch(() => {});
    return NextResponse.json({ job: updated }, { status: 201 });
  } catch (err) {
    const code = err instanceof AgentError ? err.code : 'agent_failed';
    await prisma.loadtestJob.update({ where: { id: job.id }, data: { status: 'FAILED', errorMessage: code, endedAt: new Date() } });
    const httpStatus = code === 'capacity_exceeded' ? 409 : 502;
    return NextResponse.json({ error: { code } }, { status: httpStatus });
  }
});

export const GET = withErrorHandler(async (req: NextRequest) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN' } }, { status: 403 });
  }
  const status = req.nextUrl.searchParams.get('status') ?? undefined;
  const limit = Math.min(parseInt(req.nextUrl.searchParams.get('limit') ?? '50', 10) || 50, 200);
  const rows = await prisma.loadtestJob.findMany({
    where: status ? { status: status as 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'STOPPED' } : undefined,
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: { bot: { select: { id: true, name: true, publicIp: true } } },
  });
  return NextResponse.json({ jobs: rows });
});
```

> 주의: `logAudit`의 시그니처는 기존 `apps/admin/src/lib/audit.ts`에 맞춰 구현 시 조정. 본 plan은 호출 시점·실패 흡수만 명시.

- [ ] **Step 3: 통과 + Commit**

```bash
pnpm --filter @campfire/admin test loadtest/jobs
git add apps/admin/src/app/api/v1/admin/loadtest/jobs/
git commit -m "✨ feat(admin): POST/GET /loadtest/jobs with agent fan-out"
```

---

### Task C5: DELETE /loadtest/jobs/[id]

**Files:**
- Create: `apps/admin/src/app/api/v1/admin/loadtest/jobs/[id]/route.ts`
- Create: `apps/admin/src/app/api/v1/admin/loadtest/jobs/[id]/route.test.ts`

- [ ] **Step 1: 테스트**

```ts
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { loadtestJob: { findUnique: vi.fn(), update: vi.fn() } },
}));
vi.mock('@/lib/loadtest-agent-client', () => ({
  agentDeleteJob: vi.fn(),
  AgentError: class extends Error { constructor(public code: string) { super(code); } },
}));

import { DELETE } from './route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { agentDeleteJob } from '@/lib/loadtest-agent-client';

beforeEach(() => {
  vi.clearAllMocks();
  process.env.LOADTEST_AGENT_SECRET = 'sec';
  (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } });
});

const req = {} as never;

describe('DELETE /loadtest/jobs/:id', () => {
  it('존재 + RUNNING → agent.delete 호출 + DB status=STOPPED', async () => {
    (prisma.loadtestJob.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'j1', status: 'RUNNING', bot: { id: 'loadtest-1', publicIp: '1', agentPort: 8080 },
    });
    (agentDeleteJob as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    (prisma.loadtestJob.update as ReturnType<typeof vi.fn>).mockResolvedValue({});
    const res = await DELETE(req, { params: Promise.resolve({ id: 'j1' }) });
    expect(res.status).toBe(200);
    expect(agentDeleteJob).toHaveBeenCalledWith(expect.anything(), 'sec', 'j1');
    expect(prisma.loadtestJob.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'j1' }, data: expect.objectContaining({ status: 'STOPPED' }),
    }));
  });

  it('job 없음 → 404', async () => {
    (prisma.loadtestJob.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    const res = await DELETE(req, { params: Promise.resolve({ id: 'no' }) });
    expect(res.status).toBe(404);
  });

  it('이미 종료 → 409', async () => {
    (prisma.loadtestJob.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'j2', status: 'COMPLETED', bot: { id: 'b', publicIp: 'x', agentPort: 8080 },
    });
    const res = await DELETE(req, { params: Promise.resolve({ id: 'j2' }) });
    expect(res.status).toBe(409);
  });
});
```

- [ ] **Step 2: 구현**

```ts
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { agentDeleteJob, AgentError } from '@/lib/loadtest-agent-client';

export const DELETE = withErrorHandler(async (_req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN' } }, { status: 403 });
  }
  const secret = process.env.LOADTEST_AGENT_SECRET;
  if (!secret) return NextResponse.json({ error: { code: 'CONFIG' } }, { status: 503 });

  const { id } = await ctx.params;
  const job = await prisma.loadtestJob.findUnique({
    where: { id },
    include: { bot: { select: { id: true, publicIp: true, agentPort: true } } },
  });
  if (!job) return NextResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
  if (job.status !== 'RUNNING' && job.status !== 'PENDING') {
    return NextResponse.json({ error: { code: 'ALREADY_FINISHED', status: job.status } }, { status: 409 });
  }
  try {
    await agentDeleteJob(job.bot, secret, id);
  } catch (err) {
    if (!(err instanceof AgentError && err.code === 'not_found')) throw err;
    // agent 측에 이미 없으면 그냥 DB만 정리
  }
  const updated = await prisma.loadtestJob.update({
    where: { id }, data: { status: 'STOPPED', endedAt: new Date() },
  });
  return NextResponse.json({ job: updated });
});
```

- [ ] **Step 3: 통과 + Commit**

```bash
pnpm --filter @campfire/admin test loadtest/jobs/\\[id\\]
git add apps/admin/src/app/api/v1/admin/loadtest/jobs/\[id\]/
git commit -m "✨ feat(admin): DELETE /loadtest/jobs/:id with agent SIGTERM"
```

---

### Task C6: GET /loadtest/jobs/[id]/log

**Files:**
- Create: `apps/admin/src/app/api/v1/admin/loadtest/jobs/[id]/log/route.ts`

> 단위 테스트는 C5와 패턴 동일하므로 최소화: 200 (정상 텍스트), 404 (없음), 403 (비ADMIN) 3개.

- [ ] **Step 1: 구현**

```ts
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { withErrorHandler } from '@/lib/api-error';
import { agentGetLog, AgentError } from '@/lib/loadtest-agent-client';

export const GET = withErrorHandler(async (req: NextRequest, ctx: { params: Promise<{ id: string }> }) => {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') {
    return NextResponse.json({ error: { code: 'FORBIDDEN' } }, { status: 403 });
  }
  const secret = process.env.LOADTEST_AGENT_SECRET;
  if (!secret) return NextResponse.json({ error: { code: 'CONFIG' } }, { status: 503 });

  const { id } = await ctx.params;
  const tail = Math.min(parseInt(req.nextUrl.searchParams.get('tail') ?? '200', 10) || 200, 2000);
  const job = await prisma.loadtestJob.findUnique({
    where: { id },
    include: { bot: { select: { id: true, publicIp: true, agentPort: true } } },
  });
  if (!job) return NextResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 });
  try {
    const text = await agentGetLog(job.bot, secret, id, tail);
    return new NextResponse(text, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  } catch (err) {
    if (err instanceof AgentError && err.code === 'not_found') {
      return NextResponse.json({ error: { code: 'LOG_NOT_FOUND' } }, { status: 404 });
    }
    throw err;
  }
});
```

- [ ] **Step 2: 단위 테스트 (3 케이스)**

`apps/admin/src/app/api/v1/admin/loadtest/jobs/[id]/log/route.test.ts` — C5 패턴과 동일하게 mock + 3 case 작성.

- [ ] **Step 3: 통과 + Commit**

```bash
pnpm --filter @campfire/admin test loadtest/jobs/\\[id\\]/log
git add apps/admin/src/app/api/v1/admin/loadtest/jobs/\[id\]/log
git commit -m "✨ feat(admin): GET /loadtest/jobs/:id/log proxy"
```

---

### Task C7: API 전체 통합 verify

- [ ] **Step 1: full test + typecheck**

```bash
pnpm --filter @campfire/admin test loadtest
pnpm typecheck
```

- [ ] **Step 2: dev server 띄우고 수동 호출 — `loadtest-1`에 배포된 agent와 통신 확인**

```bash
pnpm --filter @campfire/admin dev
# 다른 터미널
# (admin 세션 쿠키가 필요하므로 브라우저로 로그인 후 devtools에서 쿠키 복사)
curl -H 'Cookie: <session>' http://localhost:3001/api/v1/admin/loadtest/bots
# → bots[0] online:true, remainingCapacity:350
```

---

# Phase D — Admin UI

### Task D1: 사이드바 nav 추가

**Files:**
- Modify: `apps/admin/src/components/AdminSidebar.tsx`

- [ ] **Step 1: import 추가**

`AdminSidebar.tsx` 상단 import에 `FlaskConical` 추가:
```ts
import { /* ... */, FlaskConical } from 'lucide-react';
```

- [ ] **Step 2: NAV_ITEMS 갱신**

`server-health` 항목 바로 아래에 신규 항목 추가:
```ts
{ id: 'load-test', label: '부하 테스트', href: '/load-test', icon: FlaskConical, badge: 0 },
```

- [ ] **Step 3: Commit**

```bash
git add apps/admin/src/components/AdminSidebar.tsx
git commit -m "✨ feat(admin): add 부하 테스트 nav entry"
```

---

### Task D2: `/load-test` _lib + 단위 테스트

**Files:**
- Create: `apps/admin/src/app/load-test/_lib.ts`
- Create: `apps/admin/src/app/load-test/_lib.test.ts`

- [ ] **Step 1: 테스트**

```ts
import { describe, it, expect } from 'vitest';
import { roomNameOf, formatElapsed, remainingForBot, isCapacityExceeded } from './_lib';

describe('_lib', () => {
  it('roomNameOf', () => {
    expect(roomNameOf('CLASSROOM', 'loadtest-1')).toBe('class-loadtest-1');
    expect(roomNameOf('VOICE', 'voice-loadtest-2')).toBe('voice-voice-loadtest-2');
  });

  it('formatElapsed mm:ss', () => {
    expect(formatElapsed(0)).toBe('00:00');
    expect(formatElapsed(65)).toBe('01:05');
    expect(formatElapsed(3661)).toBe('61:01');
  });

  it('remainingForBot', () => {
    const bot = { capacityMax: 350, runningJobs: [{ publisherCount: 200 }, { publisherCount: 50 }] };
    expect(remainingForBot(bot)).toBe(100);
  });

  it('isCapacityExceeded', () => {
    expect(isCapacityExceeded(100, 99)).toBe(true);
    expect(isCapacityExceeded(100, 100)).toBe(false);
    expect(isCapacityExceeded(0, 100)).toBe(false); // 0명은 검증 의미 없음
  });
});
```

- [ ] **Step 2: 구현**

```ts
export type Kind = 'CLASSROOM' | 'VOICE';

export function roomNameOf(kind: Kind, targetId: string): string {
  return kind === 'CLASSROOM' ? `class-${targetId}` : `voice-${targetId}`;
}

export function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function remainingForBot(bot: { capacityMax: number; runningJobs: Array<{ publisherCount: number }> }): number {
  const used = bot.runningJobs.reduce((a, j) => a + j.publisherCount, 0);
  return bot.capacityMax - used;
}

export function isCapacityExceeded(publisherCount: number, remaining: number): boolean {
  if (publisherCount <= 0) return false;
  return publisherCount > remaining;
}
```

- [ ] **Step 3: 통과 + Commit**

```bash
pnpm --filter @campfire/admin test load-test/_lib
git add apps/admin/src/app/load-test/_lib.ts apps/admin/src/app/load-test/_lib.test.ts
git commit -m "✨ feat(admin): /load-test helpers (room name, capacity math, elapsed)"
```

---

### Task D3: page.tsx 스켈레톤 (서버 컴포넌트)

**Files:**
- Create: `apps/admin/src/app/load-test/page.tsx`

- [ ] **Step 1: 구현**

```tsx
import { auth } from '@/lib/auth';
import { redirect } from 'next/navigation';
import { AdminSidebar } from '@/components/AdminSidebar';
import { Breadcrumb } from '@/components/Breadcrumb';
import { LoadTestClient } from './_components/LoadTestClient';

export const dynamic = 'force-dynamic';

export default async function LoadTestPage() {
  const session = await auth();
  if (!session?.user || session.user.role !== 'ADMIN') redirect('/login');

  return (
    <div className="flex min-h-screen bg-zinc-950">
      <AdminSidebar active="load-test" />
      <main className="flex-1 overflow-x-auto">
        <Breadcrumb items={[{ label: '부하 테스트' }]} />
        <div className="p-6 space-y-6">
          <h1 className="text-2xl font-bold">부하 테스트</h1>
          <LoadTestClient />
        </div>
      </main>
    </div>
  );
}
```

> 클라이언트 컴포넌트(`LoadTestClient`)에서 모든 fetch + polling 처리. 서버 컴포넌트는 단순 게이트.

- [ ] **Step 2: Commit (LoadTestClient 미존재 — D5에서 작성)**

본 step에선 커밋 보류. D5 작성 후 일괄 커밋.

---

### Task D4: BotFleetCard 컴포넌트

**Files:**
- Create: `apps/admin/src/app/load-test/_components/BotFleetCard.tsx`

- [ ] **Step 1: 구현**

```tsx
'use client';
import { remainingForBot } from '../_lib';

type Job = { id: string; roomName: string; publisherCount: number; elapsedSec: number };
type Bot = {
  id: string; name: string; publicIp: string; capacityMax: number; enabled: boolean;
  online: boolean; remainingCapacity: number; runningJobs: Job[]; offlineReason?: string;
};

export function BotFleetCard({ bot, selected, onSelect }: { bot: Bot; selected: boolean; onSelect: () => void }) {
  const remaining = bot.online ? bot.remainingCapacity : 0;
  const used = bot.capacityMax - remaining;
  const pct = bot.online ? (used / bot.capacityMax) * 100 : 0;
  const statusLabel = !bot.enabled ? 'disabled' : !bot.online ? 'offline' : remaining === bot.capacityMax ? 'idle' : 'running';
  const statusColor = !bot.online ? 'text-red-400' : statusLabel === 'idle' ? 'text-emerald-400' : 'text-orange-400';

  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={!bot.online || !bot.enabled}
      className={`text-left rounded-xl border p-4 transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
        selected ? 'border-orange-500 bg-orange-500/10' : 'border-zinc-800 bg-zinc-900 hover:border-zinc-700'
      }`}
    >
      <div className="flex justify-between items-start">
        <div>
          <div className="font-medium text-zinc-100">{bot.name}</div>
          <div className="text-xs text-zinc-500">{bot.publicIp}</div>
        </div>
        <span className={`text-xs uppercase ${statusColor}`}>{statusLabel}</span>
      </div>
      <div className="mt-3">
        <div className="flex justify-between text-xs text-zinc-400 mb-1">
          <span>잔여 capacity</span>
          <span className="font-mono">{remaining} / {bot.capacityMax}</span>
        </div>
        <div className="h-1.5 bg-zinc-800 rounded">
          <div className="h-full bg-orange-500 rounded" style={{ width: `${pct}%` }} />
        </div>
      </div>
      {bot.runningJobs.length > 0 && (
        <div className="mt-2 text-xs text-zinc-500">진행 중 {bot.runningJobs.length}건</div>
      )}
      {!bot.online && bot.offlineReason && (
        <div className="mt-2 text-xs text-red-400">offline: {bot.offlineReason}</div>
      )}
    </button>
  );
}
```

---

### Task D5: NewTestForm + LoadTestClient (메인 클라이언트)

**Files:**
- Create: `apps/admin/src/app/load-test/_components/NewTestForm.tsx`
- Create: `apps/admin/src/app/load-test/_components/LoadTestClient.tsx`

- [ ] **Step 1: NewTestForm 구현**

```tsx
'use client';
import { useState, useMemo } from 'react';
import { isCapacityExceeded, type Kind } from '../_lib';

type Bot = { id: string; name: string; capacityMax: number; remainingCapacity: number; online: boolean; enabled: boolean };
type Target = { id: string; name: string };

export function NewTestForm({
  bots, targetsByKind, onSubmit, submitting,
}: {
  bots: Bot[];
  targetsByKind: Record<Kind, Target[]>;
  onSubmit: (input: { botId: string; kind: Kind; targetId: string; publisherCount: number; videoEnabled: boolean; durationMin: number }) => Promise<void>;
  submitting: boolean;
}) {
  const [kind, setKind] = useState<Kind>('CLASSROOM');
  const [targetId, setTargetId] = useState<string>('');
  const [publisherCount, setPublisherCount] = useState<number>(50);
  const [videoEnabled, setVideoEnabled] = useState<boolean>(true);
  const [durationMin, setDurationMin] = useState<number>(10);
  const [botId, setBotId] = useState<string>('');

  const targets = targetsByKind[kind] ?? [];
  const selectedBot = bots.find((b) => b.id === botId);
  const remaining = selectedBot?.remainingCapacity ?? 0;
  const exceeded = !!selectedBot && isCapacityExceeded(publisherCount, remaining);

  const valid = useMemo(() => (
    !!targetId && !!botId && publisherCount > 0 && publisherCount <= 350 && durationMin >= 1 && durationMin <= 120 && !exceeded
  ), [targetId, botId, publisherCount, durationMin, exceeded]);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onSubmit({ botId, kind, targetId, publisherCount, videoEnabled: kind === 'CLASSROOM' ? true : videoEnabled, durationMin });
      }}
      className="rounded-xl border border-zinc-800 bg-zinc-900 p-5 space-y-4"
    >
      <h2 className="font-semibold">새 테스트</h2>

      <div className="flex gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="kind" checked={kind === 'CLASSROOM'} onChange={() => { setKind('CLASSROOM'); setTargetId(''); }} />
          강의실
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name="kind" checked={kind === 'VOICE'} onChange={() => { setKind('VOICE'); setTargetId(''); }} />
          음성 채널
        </label>
      </div>

      <div>
        <label className="block text-xs text-zinc-400 mb-1">타겟</label>
        <select className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
          <option value="">선택…</option>
          {targets.map((t) => (<option key={t.id} value={t.id}>{t.id} — {t.name}</option>))}
        </select>
      </div>

      {kind === 'VOICE' && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={videoEnabled} onChange={(e) => setVideoEnabled(e.target.checked)} />
          카메라 ON (audio + video publish)
        </label>
      )}

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className="block text-xs text-zinc-400 mb-1">인원 수</label>
          <input
            type="number" min={1} max={350} value={publisherCount}
            onChange={(e) => setPublisherCount(parseInt(e.target.value || '0', 10))}
            className={`w-full rounded bg-zinc-950 border px-3 py-2 text-sm font-mono ${exceeded ? 'border-red-500' : 'border-zinc-700'}`}
          />
          {exceeded && selectedBot && (
            <div className="text-xs text-red-400 mt-1">선택한 봇 잔여 cap 부족 (현재 잔여 {remaining}명)</div>
          )}
        </div>
        <div>
          <label className="block text-xs text-zinc-400 mb-1">지속 시간 (분)</label>
          <input
            type="number" min={1} max={120} value={durationMin}
            onChange={(e) => setDurationMin(parseInt(e.target.value || '0', 10))}
            className="w-full rounded bg-zinc-950 border border-zinc-700 px-3 py-2 text-sm font-mono"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs text-zinc-400 mb-2">실행 봇</label>
        <div className="space-y-1">
          {bots.map((b) => (
            <label key={b.id} className={`flex items-center justify-between rounded px-3 py-2 text-sm border ${botId === b.id ? 'border-orange-500 bg-orange-500/10' : 'border-zinc-800'} ${!b.online || !b.enabled ? 'opacity-50' : 'cursor-pointer'}`}>
              <span className="flex items-center gap-2">
                <input type="radio" name="bot" checked={botId === b.id} onChange={() => setBotId(b.id)} disabled={!b.online || !b.enabled} />
                {b.name}
              </span>
              <span className="text-xs text-zinc-500 font-mono">잔여 {b.online ? b.remainingCapacity : 0} / {b.capacityMax}</span>
            </label>
          ))}
        </div>
      </div>

      <button
        type="submit" disabled={!valid || submitting}
        className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40 disabled:cursor-not-allowed hover:bg-orange-500"
      >
        {submitting ? '시작 중…' : '테스트 시작'}
      </button>
    </form>
  );
}
```

- [ ] **Step 2: LoadTestClient (메인) 구현**

```tsx
'use client';
import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/Toast';
import { BotFleetCard } from './BotFleetCard';
import { NewTestForm } from './NewTestForm';
import { RunningJobsTable } from './RunningJobsTable';
import { RecentJobsTable } from './RecentJobsTable';
import type { Kind } from '../_lib';

type Bot = {
  id: string; name: string; publicIp: string; capacityMax: number; enabled: boolean;
  online: boolean; remainingCapacity: number;
  runningJobs: Array<{ id: string; roomName: string; publisherCount: number; elapsedSec: number; startedAt: string }>;
  offlineReason?: string;
};
type Target = { id: string; name: string };
type Job = { id: string; botId: string; kind: Kind; roomName: string; publisherCount: number; status: string; startedAt: string | null; endedAt: string | null; createdAt: string; bot: { id: string; name: string } };

const POLL_MS = 5000;

export function LoadTestClient() {
  const toast = useToast();
  const [bots, setBots] = useState<Bot[]>([]);
  const [targets, setTargets] = useState<Record<Kind, Target[]>>({ CLASSROOM: [], VOICE: [] });
  const [runningJobs, setRunningJobs] = useState<Job[]>([]);
  const [recentJobs, setRecentJobs] = useState<Job[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const refetch = useCallback(async () => {
    const [botsRes, runningRes, recentRes] = await Promise.all([
      fetch('/api/v1/admin/loadtest/bots').then((r) => r.json()),
      fetch('/api/v1/admin/loadtest/jobs?status=RUNNING').then((r) => r.json()),
      fetch('/api/v1/admin/loadtest/jobs?limit=20').then((r) => r.json()),
    ]);
    setBots(botsRes.bots ?? []);
    setRunningJobs(runningRes.jobs ?? []);
    setRecentJobs((recentRes.jobs ?? []).filter((j: Job) => j.status !== 'RUNNING' && j.status !== 'PENDING').slice(0, 20));
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [cls, voice] = await Promise.all([
        fetch('/api/v1/admin/loadtest/targets?kind=CLASSROOM').then((r) => r.json()),
        fetch('/api/v1/admin/loadtest/targets?kind=VOICE').then((r) => r.json()),
      ]);
      if (!cancelled) setTargets({ CLASSROOM: cls.targets ?? [], VOICE: voice.targets ?? [] });
    })();
    refetch();
    const t = setInterval(refetch, POLL_MS);
    return () => { cancelled = true; clearInterval(t); };
  }, [refetch]);

  const handleSubmit = useCallback(async (input: { botId: string; kind: Kind; targetId: string; publisherCount: number; videoEnabled: boolean; durationMin: number }) => {
    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/admin/loadtest/jobs', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
      });
      const body = await res.json();
      if (!res.ok) {
        toast.error(`실패: ${body?.error?.code ?? res.status}`);
      } else {
        toast.success(`테스트 시작: ${body.job.roomName}`);
        await refetch();
      }
    } finally {
      setSubmitting(false);
    }
  }, [refetch, toast]);

  const handleStop = useCallback(async (jobId: string) => {
    const res = await fetch(`/api/v1/admin/loadtest/jobs/${jobId}`, { method: 'DELETE' });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      toast.error(`중지 실패: ${body?.error?.code ?? res.status}`);
    } else {
      toast.success('중지됨');
      await refetch();
    }
  }, [refetch, toast]);

  return (
    <div className="space-y-6">
      <section>
        <h2 className="text-sm font-semibold text-zinc-400 mb-2">봇 현황</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {bots.map((b) => (
            <BotFleetCard key={b.id} bot={b} selected={false} onSelect={() => {}} />
          ))}
        </div>
      </section>

      <NewTestForm bots={bots} targetsByKind={targets} onSubmit={handleSubmit} submitting={submitting} />

      <RunningJobsTable jobs={runningJobs} onStop={handleStop} />
      <RecentJobsTable jobs={recentJobs} />
    </div>
  );
}
```

- [ ] **Step 3: dev server 띄우고 페이지 로드 확인**

```bash
pnpm --filter @campfire/admin dev
# 브라우저 http://localhost:3001/admin/load-test
```

- [ ] **Step 4: Commit (page.tsx, NewTestForm, BotFleetCard, LoadTestClient 일괄)**

```bash
git add apps/admin/src/app/load-test/
git commit -m "✨ feat(admin): /load-test page + form + bot cards + 5s polling"
```

---

### Task D6: RunningJobsTable + 로그 모달

**Files:**
- Create: `apps/admin/src/app/load-test/_components/RunningJobsTable.tsx`

- [ ] **Step 1: 구현**

```tsx
'use client';
import { useState } from 'react';
import { formatElapsed } from '../_lib';

type Job = { id: string; bot: { id: string; name: string }; roomName: string; publisherCount: number; startedAt: string | null };

export function RunningJobsTable({ jobs, onStop }: { jobs: Job[]; onStop: (id: string) => Promise<void> }) {
  const [logOpen, setLogOpen] = useState<string | null>(null);
  const [logText, setLogText] = useState('');

  const openLog = async (id: string) => {
    setLogOpen(id);
    const res = await fetch(`/api/v1/admin/loadtest/jobs/${id}/log?tail=300`);
    setLogText(res.ok ? await res.text() : `(로그 가져오기 실패: ${res.status})`);
  };

  return (
    <section>
      <h2 className="text-sm font-semibold text-zinc-400 mb-2">진행 중 ({jobs.length})</h2>
      <div className="rounded-xl border border-zinc-800 bg-zinc-900 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="text-xs text-zinc-500 bg-zinc-950">
            <tr><th className="text-left p-3">Bot</th><th className="text-left p-3">Room</th><th className="text-right p-3">N</th><th className="text-right p-3">경과</th><th className="text-right p-3">동작</th></tr>
          </thead>
          <tbody>
            {jobs.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-zinc-600">진행 중 테스트 없음</td></tr>}
            {jobs.map((j) => {
              const elapsedSec = j.startedAt ? Math.floor((Date.now() - new Date(j.startedAt).getTime()) / 1000) : 0;
              return (
                <tr key={j.id} className="border-t border-zinc-800">
                  <td className="p-3 text-zinc-300">{j.bot.name}</td>
                  <td className="p-3 font-mono text-zinc-300">{j.roomName}</td>
                  <td className="p-3 text-right text-zinc-300">{j.publisherCount}</td>
                  <td className="p-3 text-right font-mono text-zinc-400">{formatElapsed(elapsedSec)}</td>
                  <td className="p-3 text-right space-x-2">
                    <button onClick={() => openLog(j.id)} className="text-xs text-zinc-400 hover:text-zinc-200">로그</button>
                    <button onClick={() => onStop(j.id)} className="text-xs text-red-400 hover:text-red-300">중지</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {logOpen && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-6 z-50" onClick={() => setLogOpen(null)}>
          <div className="bg-zinc-950 border border-zinc-800 rounded-xl max-w-4xl w-full max-h-[80vh] overflow-auto p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-2">
              <div className="text-sm text-zinc-400">로그: {logOpen}</div>
              <button onClick={() => setLogOpen(null)} className="text-zinc-500 hover:text-zinc-200">닫기</button>
            </div>
            <pre className="text-xs text-zinc-300 font-mono whitespace-pre-wrap">{logText}</pre>
          </div>
        </div>
      )}
    </section>
  );
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/admin/src/app/load-test/_components/RunningJobsTable.tsx
git commit -m "✨ feat(admin): running jobs table + log modal"
```

---

### Task D7: RecentJobsTable

**Files:**
- Create: `apps/admin/src/app/load-test/_components/RecentJobsTable.tsx`

- [ ] **Step 1: 구현**

```tsx
'use client';

type Job = { id: string; bot: { id: string; name: string }; roomName: string; publisherCount: number; status: string; startedAt: string | null; endedAt: string | null };

export function RecentJobsTable({ jobs }: { jobs: Job[] }) {
  return (
    <section>
      <h2 className="text-sm font-semibold text-zinc-400 mb-2">최근 완료 (20)</h2>
      <div className="rounded-xl border border-zinc-800 bg-zinc-900 overflow-hidden">
        <table className="w-full text-sm">
          <thead className="text-xs text-zinc-500 bg-zinc-950">
            <tr>
              <th className="text-left p-3">Bot</th>
              <th className="text-left p-3">Room</th>
              <th className="text-right p-3">N</th>
              <th className="text-left p-3">시작</th>
              <th className="text-left p-3">종료</th>
              <th className="text-left p-3">상태</th>
            </tr>
          </thead>
          <tbody>
            {jobs.length === 0 && <tr><td colSpan={6} className="p-4 text-center text-zinc-600">최근 완료된 테스트 없음</td></tr>}
            {jobs.map((j) => (
              <tr key={j.id} className="border-t border-zinc-800">
                <td className="p-3 text-zinc-300">{j.bot.name}</td>
                <td className="p-3 font-mono text-zinc-300">{j.roomName}</td>
                <td className="p-3 text-right text-zinc-300">{j.publisherCount}</td>
                <td className="p-3 text-zinc-400 text-xs">{j.startedAt ? new Date(j.startedAt).toLocaleTimeString('ko-KR') : '-'}</td>
                <td className="p-3 text-zinc-400 text-xs">{j.endedAt ? new Date(j.endedAt).toLocaleTimeString('ko-KR') : '-'}</td>
                <td className="p-3"><StatusBadge status={j.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function StatusBadge({ status }: { status: string }) {
  const cls = status === 'COMPLETED' ? 'text-emerald-400 bg-emerald-500/10'
    : status === 'FAILED' ? 'text-red-400 bg-red-500/10'
    : status === 'STOPPED' ? 'text-zinc-400 bg-zinc-500/10'
    : 'text-orange-400 bg-orange-500/10';
  return <span className={`px-2 py-0.5 rounded text-xs ${cls}`}>{status}</span>;
}
```

- [ ] **Step 2: Commit**

```bash
git add apps/admin/src/app/load-test/_components/RecentJobsTable.tsx
git commit -m "✨ feat(admin): recent jobs table with status badge"
```

---

### Task D8: 통합 검증 — `pnpm verify`

- [ ] **Step 1**

```bash
pnpm verify
```
Expected: 0 exit. lint·typecheck·test 모두 통과.

- [ ] **Step 2: 브라우저 수동 검증**

```bash
pnpm --filter @campfire/admin dev
```
체크:
- 사이드바에 "부하 테스트" 항목 보임 + FlaskConical 아이콘
- /load-test 진입 → 봇 4개 카드 (loadtest-1만 online, 나머지는 offline 표시)
- 인원=400 입력 → loadtest-1 선택 → 빨강 border + "잔여 350명" 메시지 + 시작 버튼 disabled
- 인원=10, 강의실 시나리오 → 시작 → 봇 카드 잔여 차감 → 진행 중 테이블 표시

---

# Phase E — 나머지 봇 3대(loadtest-2/3/4) agent 배포

> 코드 변경 없음. Phase A의 README §1~5 절차를 IP 3개에 반복.

### Task E1: loadtest-2 (217.142.146.128) 배포 + smoke

- [ ] Phase A README §1~5 절차 실행, BOT_ID=loadtest-2
- [ ] `curl ... http://217.142.146.128:8080/status` → 200 + capacityMax 350

### Task E2: loadtest-3 (132.145.85.248) 배포 + smoke

- [ ] 동일

### Task E3: loadtest-4 (193.122.99.124) 배포 + smoke

- [ ] 동일

### Task E4: admin에서 4대 모두 online 확인

- [ ] /load-test → 4개 카드 모두 online, 잔여 1400 합계

### Task E5: 분산 부하 smoke

- [ ] 4개 봇에 각 100명씩 30초 강의실 부하 → admin 진행 중 4건 표시 → 자동 종료 후 최근 완료 4건 표시

---

# Phase F — terraform-loadtest 4대 통합 (선택)

> 신규 3대가 console로 수동 프로비저닝됐다면, terraform state로 흡수해 reproducibility 확보. 본 작업 중단 위험은 적지만 destroy 명령 한 번 잘못 치면 인스턴스 삭제 가능 — 반드시 plan 확인.

### Task F1: main.tf 리팩토링 (count = 4 + locals)

**Files:**
- Modify: `infra/terraform-loadtest/main.tf`

- [ ] **Step 1: locals 추가 + count 적용**

```hcl
locals {
  bots = {
    "loadtest-1" = "campfire-loadtest-1"
    "loadtest-2" = "campfire-loadtest-2"
    "loadtest-3" = "campfire-loadtest-3"
    "loadtest-4" = "campfire-loadtest-4"
  }
}

resource "oci_core_instance" "loadtest_generator" {
  for_each = local.bots
  display_name = "instance-prod-${each.value}"
  # ... 나머지 동일
  freeform_tags = {
    project = "campfire"
    env     = "loadtest"
    role    = "loadtest-generator"
    bot_id  = each.key
  }
}

output "public_ips" {
  value = { for k, v in oci_core_instance.loadtest_generator : k => v.public_ip }
}
```

- [ ] **Step 2: 신규 3대 state import**

기존 1대는 이미 state에 있음. 새 3대만 import:
```bash
# OCI Console에서 각 인스턴스 OCID 확인
terraform import 'oci_core_instance.loadtest_generator["loadtest-2"]' ocid1.instance.oc1...
terraform import 'oci_core_instance.loadtest_generator["loadtest-3"]' ocid1.instance.oc1...
terraform import 'oci_core_instance.loadtest_generator["loadtest-4"]' ocid1.instance.oc1...
```

- [ ] **Step 3: plan 확인 — "0 to add, 0 to destroy"**

```bash
terraform plan
```
Expected: changes는 display_name·tag 정도. **destroy/add 0** 확인. 아니면 즉시 중단.

- [ ] **Step 4: apply (안전 확인 후)**

```bash
terraform apply
```

- [ ] **Step 5: Commit**

```bash
git add infra/terraform-loadtest/main.tf infra/terraform-loadtest/terraform.tfstate
git commit -m "♻️ refactor(terraform-loadtest): unify 4 bots under for_each"
```

> **위험 메모**: terraform.tfstate를 git에 넣을 때 secret이 포함될 위험 — 기존 패턴 따라가되 OCID·키 노출 여부 확인.

---

# Phase G — Playwright E2E

### Task G1: load-test.spec.ts

**Files:**
- Create: `apps/admin/e2e/load-test.spec.ts`

- [ ] **Step 1: 기존 admin e2e 패턴 확인**

```bash
ls apps/admin/e2e/ 2>/dev/null
cat apps/admin/e2e/*.spec.ts 2>/dev/null | head -50  # auth helper 위치 파악
```

- [ ] **Step 2: E2E 작성**

```ts
import { test, expect } from '@playwright/test';

test.describe('admin /load-test', () => {
  test.beforeEach(async ({ page }) => {
    // 기존 e2e 헬퍼 (loginAsAdmin 류)가 있다면 그것 사용
    await page.goto('/admin/login');
    await page.fill('input[name=email]', process.env.E2E_ADMIN_EMAIL!);
    await page.fill('input[name=password]', process.env.E2E_ADMIN_PASSWORD!);
    await page.click('button[type=submit]');
    await page.waitForURL('**/admin');
  });

  test('봇 4대 카드 표시 + 사이드바 항목', async ({ page }) => {
    await page.goto('/admin/load-test');
    await expect(page.getByText('부하 테스트')).toBeVisible();
    for (const id of ['loadtest-1', 'loadtest-2', 'loadtest-3', 'loadtest-4']) {
      await expect(page.getByText(id)).toBeVisible();
    }
  });

  test('인원 초과 입력 시 빨강 border + 시작 disabled', async ({ page }) => {
    await page.goto('/admin/load-test');
    await page.locator('input[type=radio][name=bot][value="loadtest-1" i]').first().check();
    await page.locator('input[type=number]').first().fill('500');
    const submit = page.getByRole('button', { name: '테스트 시작' });
    await expect(submit).toBeDisabled();
    await expect(page.getByText(/잔여.*명/)).toBeVisible();
  });
});
```

> 헬퍼 함수가 이미 있다면 import하여 재사용. 위 예시는 일반화 패턴.

- [ ] **Step 3: 실행 (CI 또는 로컬)**

```bash
pnpm --filter @campfire/admin exec playwright test load-test
```

- [ ] **Step 4: Commit**

```bash
git add apps/admin/e2e/load-test.spec.ts
git commit -m "🧪 test(admin): /load-test E2E smoke (cards + capacity warning)"
```

---

## 자체 검증 루프 (CONSTITUTION §3.4)

각 Phase 종료 시:
- [ ] `pnpm verify` (lint + typecheck + test) → 0 exit
- [ ] `scripts/audit/run.sh admin` exit 0 + 점수 ↑ (해당 도메인 audit script가 있다면)
- [ ] 변경 staged diff에 API_KEY/SECRET/PASSWORD/TOKEN 패턴 없음
- [ ] 금지 영역 (NextAuth core, Socket.io room/event, LiveKit token/webhook, .env, deploy.sh) 미수정
- [ ] WORKLOG.md 갱신 (오늘 한 일 / 다음 할 일 / 블로킹)

## 최종 Definition of Done

설계 §14와 동일:
- pnpm verify 통과
- admin /load-test에 봇 4개 표시, 4개 모두 online
- 강의실/음성채널 시나리오 폼 입력 → 실제 봇에서 lk perf fork → Grafana publisher 증가 관찰
- 인원 > 봇 잔여 cap → 빨강 + 메시지 + 시작 disabled
- Stop → 봇 SIGTERM → 30초 내 LiveKit 룸 정리
- 음성채널 카메라 ON/OFF 토글 → agent 명령에 video-publishers 반영
- LoadtestJob status 전이 정확 (PENDING→RUNNING→COMPLETED/STOPPED/FAILED)
- 단위 테스트 + Playwright E2E 그린
