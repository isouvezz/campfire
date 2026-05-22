import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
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
        subscriberCount: j.subscriberCount ?? 0,
        startedAt: j.startedAt,
        elapsedSec: j.elapsedSec,
      })),
    });
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let buf = '';
      let aborted = false;
      req.on('data', (c) => {
        if (aborted) return;
        buf += c;
        if (buf.length > 16384) {
          aborted = true;
          req.destroy();
          reject(new Error('body_too_large'));
        }
      });
      req.on('end', () => {
        if (!aborted) {
          try { resolve(buf ? JSON.parse(buf) : {}); } catch (e) { reject(e); }
        }
      });
      req.on('error', reject);
    });
  }

  async function handlePostJobs(req, res) {
    let body;
    try {
      body = await readBody(req);
    } catch (e) {
      return sendJson(res, 400, { error: 'invalid_json' });
    }
    const { id, roomName, publisherCount, videoEnabled, durationSec } = body ?? {};
    // subscriberCount는 옵션. 없으면 0 (하위 호환).
    const subscriberCount = Number.isInteger(body?.subscriberCount) && body.subscriberCount >= 0
      ? body.subscriberCount
      : 0;
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
      return sendJson(res, 400, { error: 'invalid_id' });
    }
    if (!roomName || !Number.isInteger(publisherCount) || publisherCount < 1
        || typeof videoEnabled !== 'boolean' || !Number.isInteger(durationSec) || durationSec < 1) {
      return sendJson(res, 400, { error: 'invalid_body' });
    }
    const existing = registry.get(id);
    if (existing) {
      return sendJson(res, 200, { status: 'already', pid: existing.pid, logPath: existing.logPath });
    }
    const totalLoad = publisherCount + subscriberCount;
    if (!registry.canFit(totalLoad)) {
      return sendJson(res, 409, { error: 'capacity_exceeded', remaining: registry.remainingCapacity() });
    }
    const spawned = spawnImpl({
      lkBin, url: livekitUrl, apiKey: livekitApiKey, apiSecret: livekitApiSecret,
      roomName, publisherCount, subscriberCount, videoEnabled, durationSec, logDir, jobId: id,
    });
    const startedAt = new Date();
    registry.add({ id, publisherCount, subscriberCount, roomName, startedAt, pid: spawned.pid, logPath: spawned.logPath });
    const cleanup = () => registry.remove(id);
    spawned.child.on('close', cleanup);
    spawned.child.on('error', cleanup);
    spawned.child.on('exit', cleanup);
    sendJson(res, 200, { status: 'started', pid: spawned.pid, logPath: spawned.logPath });
  }

  const server = createServer(async (req, res) => {
    if (!authorize(req, res)) return;
    try {
      if (req.method === 'GET' && req.url === '/status') return handleStatus(req, res);
      if (req.method === 'POST' && req.url === '/jobs') return handlePostJobs(req, res);
      const logMatch = req.url.match(/^\/jobs\/([^/]+)\/log(?:\?tail=(\d+))?$/);
      if (req.method === 'GET' && logMatch) {
        const jobId = logMatch[1];
        const tail = Math.min(parseInt(logMatch[2] || '200', 10), 10000);
        const path = `${logDir}/${jobId}.log`;
        if (!existsSync(path)) return sendJson(res, 404, { error: 'log_not_found' });
        const stats = statSync(path);
        const MAX_LOG_BYTES = 10 * 1024 * 1024; // 10 MiB
        if (stats.size > MAX_LOG_BYTES) {
          return sendJson(res, 413, { error: 'log_too_large', sizeBytes: stats.size });
        }
        const text = readFileSync(path, 'utf8');
        const lines = text.split('\n');
        if (lines[lines.length - 1] === '') lines.pop();
        const slice = lines.slice(Math.max(0, lines.length - tail));
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(slice.join('\n'));
        return;
      }
      const deleteMatch = req.url.match(/^\/jobs\/([^/]+)$/);
      if (req.method === 'DELETE' && deleteMatch) {
        const jobId = deleteMatch[1];
        const job = registry.get(jobId);
        if (!job) return sendJson(res, 404, { error: 'not_found' });
        try { process.kill(job.pid, 'SIGTERM'); } catch (e) { /* already dead */ }
        // 5s 후 SIGKILL 보장
        setTimeout(() => {
          try { process.kill(job.pid, 'SIGKILL'); } catch (e) { /* */ }
        }, 5000).unref();
        registry.remove(jobId);
        return sendJson(res, 200, { status: 'stopped' });
      }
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
