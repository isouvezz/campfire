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
