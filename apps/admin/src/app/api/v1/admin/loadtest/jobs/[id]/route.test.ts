import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { loadtestJob: { findUnique: vi.fn(), update: vi.fn() } },
}));
vi.mock('@/lib/loadtest-agent-client', () => ({
  agentDeleteJob: vi.fn(),
  AgentError: class extends Error {
    constructor(public code: string) {
      super(code);
    }
  },
}));

import { DELETE } from './route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { agentDeleteJob } from '@/lib/loadtest-agent-client';

beforeEach(() => {
  vi.clearAllMocks();
  process.env['LOADTEST_AGENT_SECRET'] = 'sec';
  (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } });
});

const req = {} as never;

describe('DELETE /loadtest/jobs/:id', () => {
  it('존재 + RUNNING → agent.delete 호출 + DB status=STOPPED', async () => {
    (prisma.loadtestJob.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'j1',
      status: 'RUNNING',
      bot: { id: 'loadtest-1', publicIp: '1', agentPort: 8080 },
    });
    (agentDeleteJob as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    (prisma.loadtestJob.update as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'j1',
      status: 'STOPPED',
    });
    const res = await DELETE(req, { params: Promise.resolve({ id: 'j1' }) });
    expect(res.status).toBe(200);
    expect(agentDeleteJob).toHaveBeenCalledWith(expect.anything(), 'sec', 'j1');
    expect(prisma.loadtestJob.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'j1' },
        data: expect.objectContaining({ status: 'STOPPED' }),
      }),
    );
  });

  it('job 없음 → 404', async () => {
    (prisma.loadtestJob.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    const res = await DELETE(req, { params: Promise.resolve({ id: 'no' }) });
    expect(res.status).toBe(404);
  });

  it('이미 종료 → 409', async () => {
    (prisma.loadtestJob.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'j2',
      status: 'COMPLETED',
      bot: { id: 'b', publicIp: 'x', agentPort: 8080 },
    });
    const res = await DELETE(req, { params: Promise.resolve({ id: 'j2' }) });
    expect(res.status).toBe(409);
  });
});
