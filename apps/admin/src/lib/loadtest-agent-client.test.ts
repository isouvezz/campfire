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
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(call[0]).toBe('http://1.2.3.4:8080/status');
    expect(call[1].headers.Authorization).toBe('Bearer test-secret');
  });

  it('postJob → body 검증', async () => {
    (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      new Response(JSON.stringify({ status: 'started', pid: 1 }), { status: 200 }),
    );
    await agentPostJob(bot, SECRET, { id: 'j1', roomName: 'r', publisherCount: 10, videoEnabled: true, durationSec: 60 });
    const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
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

  it('LOADTEST_AGENT_USE_PRIVATE_IP=true + privateIp 있음 → private IP 사용', async () => {
    const prev = process.env['LOADTEST_AGENT_USE_PRIVATE_IP'];
    process.env['LOADTEST_AGENT_USE_PRIVATE_IP'] = 'true';
    try {
      (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
        new Response(JSON.stringify({ botId: 'b', capacityMax: 350, remainingCapacity: 350, runningJobs: [] }), { status: 200 }),
      );
      await agentGetStatus({ id: 'b', publicIp: '1.2.3.4', privateIp: '10.0.1.171', agentPort: 8080 }, SECRET);
      const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
      expect(call[0]).toBe('http://10.0.1.171:8080/status');
    } finally {
      if (prev === undefined) delete process.env['LOADTEST_AGENT_USE_PRIVATE_IP'];
      else process.env['LOADTEST_AGENT_USE_PRIVATE_IP'] = prev;
    }
  });

  it('USE_PRIVATE_IP=true 이지만 privateIp null → public IP fallback', async () => {
    const prev = process.env['LOADTEST_AGENT_USE_PRIVATE_IP'];
    process.env['LOADTEST_AGENT_USE_PRIVATE_IP'] = 'true';
    try {
      (fetch as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
        new Response(JSON.stringify({ botId: 'b', capacityMax: 350, remainingCapacity: 350, runningJobs: [] }), { status: 200 }),
      );
      await agentGetStatus({ id: 'b', publicIp: '1.2.3.4', privateIp: null, agentPort: 8080 }, SECRET);
      const call = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
      expect(call[0]).toBe('http://1.2.3.4:8080/status');
    } finally {
      if (prev === undefined) delete process.env['LOADTEST_AGENT_USE_PRIVATE_IP'];
      else process.env['LOADTEST_AGENT_USE_PRIVATE_IP'] = prev;
    }
  });
});
