import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: {
    loadtestBot: { findMany: vi.fn() },
    loadtestJob: { findMany: vi.fn(), update: vi.fn() },
  },
}));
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
  process.env['LOADTEST_AGENT_SECRET'] = 'test-secret';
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
    (prisma.loadtestJob.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]); // running 없음
    (agentGetStatus as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ botId: 'loadtest-1', capacityMax: 700, remainingCapacity: 999, runningJobs: [] }) // agent 측 cap 값은 admin에서 무시
      .mockRejectedValueOnce(new Error('connect timeout'));
    const res = await GET({} as never);
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.bots).toHaveLength(2);
    // remainingCapacity = DB bot.capacityMax(350) - sum(running.publisherCount=0) = 350
    expect(data.bots[0]).toMatchObject({ id: 'loadtest-1', online: true, remainingCapacity: 350 });
    expect(data.bots[1]).toMatchObject({ id: 'loadtest-2', online: false, remainingCapacity: 0 });
  });

  it('remainingCapacity는 DB 기준 — RUNNING publisher 합산 차감', async () => {
    (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { role: 'ADMIN' } });
    (prisma.loadtestBot.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 'loadtest-1', name: 'l1', publicIp: '1.1.1.1', agentPort: 8080, capacityMax: 350, enabled: true },
    ]);
    // DB에 RUNNING 2건 (50명 + 100명) — 모두 agent에서도 alive
    (prisma.loadtestJob.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 'a', startedAt: new Date(), durationSec: 600, publisherCount: 50 },
      { id: 'b', startedAt: new Date(), durationSec: 600, publisherCount: 100 },
    ]);
    (agentGetStatus as ReturnType<typeof vi.fn>).mockResolvedValue({
      botId: 'loadtest-1', capacityMax: 700, remainingCapacity: 552,
      runningJobs: [
        { id: 'a', roomName: 'r1', publisherCount: 50, startedAt: new Date().toISOString(), elapsedSec: 1 },
        { id: 'b', roomName: 'r2', publisherCount: 100, startedAt: new Date().toISOString(), elapsedSec: 1 },
      ],
    });
    const res = await GET({} as never);
    const data = await res.json();
    // 350 - (50 + 100) = 200
    expect(data.bots[0].remainingCapacity).toBe(200);
  });

  it('DB에 RUNNING이지만 agent runningJobs에 없는 job → 자동 COMPLETED/FAILED 처리', async () => {
    (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { role: 'ADMIN' } });
    (prisma.loadtestBot.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 'loadtest-1', name: 'l1', publicIp: '1.1.1.1', agentPort: 8080, capacityMax: 700, enabled: true },
    ]);
    const startedLongAgo = new Date(Date.now() - 11 * 60 * 1000); // 11분 전 시작
    const startedRecent = new Date(Date.now() - 30 * 1000);       // 30초 전 시작 (durationSec=600 이라 미만료)
    (prisma.loadtestJob.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 'job-natural-end', startedAt: startedLongAgo, durationSec: 600 }, // 10분짜리, 11분 경과 → COMPLETED
      { id: 'job-unexpected',  startedAt: startedRecent,  durationSec: 600 }, // 10분짜리, 30초 경과 → FAILED
    ]);
    (agentGetStatus as ReturnType<typeof vi.fn>).mockResolvedValue({
      botId: 'loadtest-1', capacityMax: 700, remainingCapacity: 700, runningJobs: [], // agent에 없음
    });

    await GET({} as never);

    const updateCalls = (prisma.loadtestJob.update as ReturnType<typeof vi.fn>).mock.calls;
    expect(updateCalls).toHaveLength(2);
    const natural = updateCalls.find((c) => c[0].where.id === 'job-natural-end')!;
    const failed = updateCalls.find((c) => c[0].where.id === 'job-unexpected')!;
    expect(natural[0].data.status).toBe('COMPLETED');
    expect(natural[0].data.errorMessage).toBeNull();
    expect(failed[0].data.status).toBe('FAILED');
    expect(failed[0].data.errorMessage).toBe('agent_terminated_unexpectedly');
  });

  it('agent runningJobs에 있는 job은 정리 안 함', async () => {
    (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { role: 'ADMIN' } });
    (prisma.loadtestBot.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 'loadtest-1', name: 'l1', publicIp: '1.1.1.1', agentPort: 8080, capacityMax: 700, enabled: true },
    ]);
    (prisma.loadtestJob.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 'job-alive', startedAt: new Date(), durationSec: 600 },
    ]);
    (agentGetStatus as ReturnType<typeof vi.fn>).mockResolvedValue({
      botId: 'loadtest-1', capacityMax: 700, remainingCapacity: 600,
      runningJobs: [{ id: 'job-alive', roomName: 'r', publisherCount: 50, startedAt: new Date().toISOString(), elapsedSec: 10 }],
    });
    await GET({} as never);
    expect((prisma.loadtestJob.update as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(0);
  });
});
