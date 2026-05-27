import { describe, it, expect, beforeEach, vi } from 'vitest';

const { prismaMock } = vi.hoisted(() => {
  const cronJob = { upsert: vi.fn(), findUnique: vi.fn() };
  const cronJobRun = { create: vi.fn(), update: vi.fn() };
  return { prismaMock: { cronJob, cronJobRun } };
});
vi.mock('./prisma.js', () => ({ prisma: prismaMock }));
vi.mock('node-cron', () => ({ default: { schedule: vi.fn(() => ({ stop: vi.fn() })) } }));

import { registerCron, executeCron, _resetCronRegistry } from './cron-registry.js';
import { cronRunCounter } from './metrics.js';

async function counterValue(job: string, status: string): Promise<number> {
  const m = await cronRunCounter.get();
  const entry = m.values.find((v) => v.labels.cron_job === job && v.labels.status === status);
  return entry?.value ?? 0;
}

describe('cron-registry status counter', () => {
  beforeEach(() => {
    _resetCronRegistry();
    cronRunCounter.reset();
    prismaMock.cronJob.upsert.mockResolvedValue({});
    prismaMock.cronJobRun.create.mockResolvedValue({ id: 'run-1' });
    prismaMock.cronJobRun.update.mockResolvedValue({});
  });

  it('성공 시 SUCCESS 카운터 증가', async () => {
    prismaMock.cronJob.findUnique.mockResolvedValue({ enabled: true });
    await registerCron({ name: 'job-ok', expression: '* * * * *', fn: () => 'done' });
    await executeCron('job-ok', 'CRON');
    expect(await counterValue('job-ok', 'SUCCESS')).toBe(1);
  });

  it('throw 시 FAILED 카운터 증가', async () => {
    prismaMock.cronJob.findUnique.mockResolvedValue({ enabled: true });
    await registerCron({ name: 'job-bad', expression: '* * * * *', fn: () => { throw new Error('boom'); } });
    await executeCron('job-bad', 'CRON');
    expect(await counterValue('job-bad', 'FAILED')).toBe(1);
  });

  it('비활성 시 SKIPPED 카운터 증가', async () => {
    prismaMock.cronJob.findUnique.mockResolvedValue({ enabled: false });
    await registerCron({ name: 'job-off', expression: '* * * * *', fn: () => 'x' });
    await executeCron('job-off', 'CRON');
    expect(await counterValue('job-off', 'SKIPPED')).toBe(1);
  });
});
