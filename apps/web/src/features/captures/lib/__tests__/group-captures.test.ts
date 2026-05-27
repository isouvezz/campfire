import { describe, it, expect } from 'vitest';
import { groupByJob, type CaptureRow, type SkipRow } from '../group-captures';

const roster = [{ userId: 'u1', name: 'A' }, { userId: 'u2', name: 'B' }, { userId: 'u3', name: 'C' }];
const captures: CaptureRow[] = [{ id: 'c1', userId: 'u1', jobId: 'cap-202605261000', capturedAt: '2026-05-26T01:00:33Z' }];
const skips: SkipRow[] = [{ userId: 'u2', jobId: 'cap-202605261000', reason: 'CAMERA_OFF', capturedAt: '2026-05-26T01:00:00Z' }];

describe('groupByJob', () => {
  it('잡별로 captured/skipped/noResponse 분류', () => {
    const jobs = groupByJob(captures, skips, roster);
    expect(jobs).toHaveLength(1);
    const j = jobs[0]!;
    expect(j.jobId).toBe('cap-202605261000');
    expect(j.summary).toEqual({ captured: 1, skipped: 1, noResponse: 1 });
    const u1 = j.entries.find((e) => e.userId === 'u1');
    expect(u1?.status).toBe('captured');
    expect(j.entries.find((e) => e.userId === 'u2')?.status).toBe('skipped');
    expect(j.entries.find((e) => e.userId === 'u3')?.status).toBe('noResponse');
  });
});
