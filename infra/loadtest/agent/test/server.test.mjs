import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync } from 'node:fs';
import { createAgent } from '../server.mjs';

const SECRET = 'test-secret-123';
let agent;
let baseUrl;
// jobId → close callback (registered by mock spawnImpl)
const closeCbs = new Map();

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
    spawnImpl: (opts) => {
      const child = {
        on: (evt, cb) => { if (evt === 'close') closeCbs.set(opts.jobId, cb); },
        kill: () => {},
      };
      return { pid: 9999, logPath: '/tmp/x.log', child };
    },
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

test('POST /jobs path-traversal id → 400', async () => {
  const res = await postJob({
    id: '../etc/pwn', roomName: 'r', publisherCount: 1, videoEnabled: true, durationSec: 1,
  });
  assert.equal(res.status, 400);
});

test('POST /jobs malformed JSON → 400', async () => {
  const res = await fetch(`${baseUrl}/jobs`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${SECRET}`, 'Content-Type': 'application/json' },
    body: '{not json',
  });
  assert.equal(res.status, 400);
});

test('child close → registry cleanup → capacity restored', async () => {
  // job-A was added in earlier test with publisherCount=50 → remaining=300
  // Now simulate close
  const cb = closeCbs.get('job-A');
  assert.ok(cb, 'close callback registered');
  cb();
  const r = await fetch(`${baseUrl}/status`, { headers: { Authorization: `Bearer ${SECRET}` } });
  const body = await r.json();
  assert.equal(body.remainingCapacity, 350);
});

test('DELETE /jobs/:id 존재 → 200', async () => {
  // After previous tests, job-A should still be in registry (was added in POST /jobs test).
  // Or — depending on test ordering, you may need to POST a fresh job first.
  // SAFEST: post a job in this test, then delete it.
  const postRes = await postJob({
    id: 'job-DEL', roomName: 'class-loadtest-del', publisherCount: 10, videoEnabled: true, durationSec: 60,
  });
  assert.equal(postRes.status, 200);
  const res = await fetch(`${baseUrl}/jobs/job-DEL`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${SECRET}` },
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'stopped');
});

test('DELETE /jobs/:id 없음 → 404', async () => {
  const res = await fetch(`${baseUrl}/jobs/no-such-job`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${SECRET}` },
  });
  assert.equal(res.status, 404);
});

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

test('GET /jobs/:id/log tail=2 without trailing newline → 마지막 2줄', async () => {
  writeFileSync('/tmp/loadtest-agent-test/log-B.log', 'L1\nL2\nL3\nL4\nL5'); // no trailing \n
  const res = await fetch(`${baseUrl}/jobs/log-B/log?tail=2`, {
    headers: { Authorization: `Bearer ${SECRET}` },
  });
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.equal(text, 'L4\nL5');
});

test('GET /jobs/:id/log file > 10MiB → 413', async () => {
  // Generate a >10MiB file
  const big = Buffer.alloc(11 * 1024 * 1024, 'A').toString();
  writeFileSync('/tmp/loadtest-agent-test/log-BIG.log', big);
  const res = await fetch(`${baseUrl}/jobs/log-BIG/log`, {
    headers: { Authorization: `Bearer ${SECRET}` },
  });
  assert.equal(res.status, 413);
  const body = await res.json();
  assert.equal(body.error, 'log_too_large');
});
