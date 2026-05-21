type Bot = { id: string; publicIp: string; agentPort: number };

export class AgentError extends Error {
  constructor(public code: string, message?: string) {
    super(message ? `${code}: ${message}` : code);
    this.name = 'AgentError';
  }
}

function baseUrl(bot: Bot) {
  return `http://${bot.publicIp}:${bot.agentPort}`;
}

async function call<T = unknown>(
  bot: Bot,
  secret: string,
  path: string,
  init?: RequestInit,
): Promise<{ ok: boolean; status: number; body: T | null; text: string }> {
  const res = await fetch(`${baseUrl(bot)}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${secret}`, ...(init?.headers ?? {}) },
    signal: AbortSignal.timeout(5000),
  });
  const text = await res.text();
  let body: T | null = null;
  try {
    body = text ? (JSON.parse(text) as T) : null;
  } catch {
    /* non-JSON response — leave body null, text still available */
  }
  return { ok: res.ok, status: res.status, body, text };
}

export interface AgentStatus {
  botId: string;
  capacityMax: number;
  remainingCapacity: number;
  runningJobs: Array<{
    id: string;
    roomName: string;
    publisherCount: number;
    startedAt: string;
    elapsedSec: number;
  }>;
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

export async function agentPostJob(
  bot: Bot,
  secret: string,
  job: AgentJobInput,
): Promise<{ pid: number }> {
  const r = await call<{ status: string; pid: number; remaining?: number }>(
    bot,
    secret,
    '/jobs',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(job),
    },
  );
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

export async function agentGetLog(
  bot: Bot,
  secret: string,
  jobId: string,
  tail = 200,
): Promise<string> {
  const r = await call(bot, secret, `/jobs/${encodeURIComponent(jobId)}/log?tail=${tail}`);
  if (r.status === 401) throw new AgentError('agent_unauthorized');
  if (r.status === 404) throw new AgentError('not_found');
  if (!r.ok) throw new AgentError('agent_failed', `status ${r.status}`);
  return r.text;
}
