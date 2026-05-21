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
