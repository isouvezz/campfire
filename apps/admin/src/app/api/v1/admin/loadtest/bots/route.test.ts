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
