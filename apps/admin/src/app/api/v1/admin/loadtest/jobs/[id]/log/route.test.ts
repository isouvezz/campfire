import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/auth', () => ({ auth: vi.fn() }));
vi.mock('@/lib/prisma', () => ({
  prisma: { loadtestJob: { findUnique: vi.fn() } },
}));
vi.mock('@/lib/loadtest-agent-client', () => ({
  agentGetLog: vi.fn(),
  AgentError: class extends Error {
    constructor(public code: string) {
      super(code);
    }
  },
}));

import { GET } from './route';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { agentGetLog } from '@/lib/loadtest-agent-client';

beforeEach(() => {
  vi.clearAllMocks();
  process.env['LOADTEST_AGENT_SECRET'] = 'sec';
  (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: 'u1', role: 'ADMIN' } });
});

function req(tail?: string) {
  const url = new URL(`http://x/api${tail ? `?tail=${tail}` : ''}`);
  return { nextUrl: url } as never;
}

describe('GET /loadtest/jobs/:id/log', () => {
  it('정상 → 200 + text 본문', async () => {
    (prisma.loadtestJob.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'j1',
      bot: { id: 'loadtest-1', publicIp: '1', agentPort: 8080 },
    });
    (agentGetLog as ReturnType<typeof vi.fn>).mockResolvedValue('hello\nlog');
    const res = await GET(req('100'), { params: Promise.resolve({ id: 'j1' }) });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe('text/plain; charset=utf-8');
    const text = await res.text();
    expect(text).toBe('hello\nlog');
  });

  it('job 없음 → 404', async () => {
    (prisma.loadtestJob.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue(null);
    const res = await GET(req(), { params: Promise.resolve({ id: 'no' }) });
    expect(res.status).toBe(404);
  });

  it('비-ADMIN → 403', async () => {
    (auth as ReturnType<typeof vi.fn>).mockResolvedValue({ user: { id: 'u1', role: 'USER' } });
    const res = await GET(req(), { params: Promise.resolve({ id: 'j1' }) });
    expect(res.status).toBe(403);
  });
});
