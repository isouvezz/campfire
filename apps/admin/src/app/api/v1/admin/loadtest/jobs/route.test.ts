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
vi.mock('@/lib/audit', () => ({ logAudit: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/loadtest-agent-client', () => ({
  agentPostJob: vi.fn(),
  AgentError: class extends Error {
    constructor(public code: string, m?: string) {
      super(m ?? code);
    }
  },
}));

import { POST } from './route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { agentPostJob } from '@/lib/loadtest-agent-client';

beforeEach(() => {
  vi.clearAllMocks();
  process.env['LOADTEST_AGENT_SECRET'] = 'sec';
  (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } });
});

function req(body: unknown) {
  return new Request('http://x/api', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  }) as never;
}

describe('POST /loadtest/jobs', () => {
  it('CLASSROOM 정상 → 201 + room=class-{id}', async () => {
    (prisma.loadtestBot.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'loadtest-1',
      publicIp: '1.1.1.1',
      agentPort: 8080,
      enabled: true,
    });
    (prisma.class.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'loadtest-1' });
    (prisma.loadtestJob.create as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'cuid1',
      roomName: 'class-loadtest-1',
    });
    (agentPostJob as ReturnType<typeof vi.fn>).mockResolvedValue({ pid: 111 });
    (prisma.loadtestJob.update as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'cuid1',
      roomName: 'class-loadtest-1',
      status: 'RUNNING',
    });
    const res = await POST(
      req({
        botId: 'loadtest-1',
        kind: 'CLASSROOM',
        targetId: 'loadtest-1',
        publisherCount: 50,
        videoEnabled: true,
        durationMin: 10,
      }),
    );
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.job.roomName).toBe('class-loadtest-1');
    expect(agentPostJob).toHaveBeenCalledWith(
      expect.anything(),
      'sec',
      expect.objectContaining({
        roomName: 'class-loadtest-1',
        publisherCount: 50,
        videoEnabled: true,
        durationSec: 600,
      }),
    );
  });

  it('VOICE + videoEnabled=false → room=voice-{id}, video=false', async () => {
    (prisma.loadtestBot.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'loadtest-2',
      publicIp: '2',
      agentPort: 8080,
      enabled: true,
    });
    (prisma.channel.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'voice-loadtest-1',
      type: 'VOICE',
    });
    (prisma.loadtestJob.create as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'cuid2',
      roomName: 'voice-voice-loadtest-1',
    });
    (agentPostJob as ReturnType<typeof vi.fn>).mockResolvedValue({ pid: 222 });
    (prisma.loadtestJob.update as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'cuid2',
      roomName: 'voice-voice-loadtest-1',
      status: 'RUNNING',
    });
    const res = await POST(
      req({
        botId: 'loadtest-2',
        kind: 'VOICE',
        targetId: 'voice-loadtest-1',
        publisherCount: 30,
        videoEnabled: false,
        durationMin: 5,
      }),
    );
    expect(res.status).toBe(201);
    expect(agentPostJob).toHaveBeenCalledWith(
      expect.anything(),
      'sec',
      expect.objectContaining({
        roomName: 'voice-voice-loadtest-1',
        videoEnabled: false,
        durationSec: 300,
      }),
    );
  });

  it('잘못된 schema → 400', async () => {
    const res = await POST(
      req({
        botId: 'x',
        kind: 'CLASSROOM',
        targetId: 'y',
        publisherCount: 0,
        videoEnabled: true,
        durationMin: 10,
      }),
    );
    expect(res.status).toBe(400);
  });

  it('봇 disabled → 400', async () => {
    (prisma.loadtestBot.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'loadtest-1',
      enabled: false,
    });
    const res = await POST(
      req({
        botId: 'loadtest-1',
        kind: 'CLASSROOM',
        targetId: 'loadtest-1',
        publisherCount: 10,
        videoEnabled: true,
        durationMin: 10,
      }),
    );
    expect(res.status).toBe(400);
  });

  it('agent 409 → 409 + DB status=FAILED', async () => {
    (prisma.loadtestBot.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'loadtest-1',
      publicIp: '1',
      agentPort: 8080,
      enabled: true,
    });
    (prisma.class.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'loadtest-1' });
    (prisma.loadtestJob.create as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 'cuid3' });
    const { AgentError } = await import('@/lib/loadtest-agent-client');
    (agentPostJob as ReturnType<typeof vi.fn>).mockRejectedValue(new AgentError('capacity_exceeded'));
    (prisma.loadtestJob.update as ReturnType<typeof vi.fn>).mockResolvedValue({});
    const res = await POST(
      req({
        botId: 'loadtest-1',
        kind: 'CLASSROOM',
        targetId: 'loadtest-1',
        publisherCount: 50,
        videoEnabled: true,
        durationMin: 10,
      }),
    );
    expect(res.status).toBe(409);
    expect(prisma.loadtestJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'cuid3' },
        data: expect.objectContaining({ status: 'FAILED' }),
      }),
    );
  });
});
