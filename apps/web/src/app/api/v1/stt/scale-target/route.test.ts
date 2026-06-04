import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('@/lib/stt-pool', () => ({
  verifyCallbackSignature: vi.fn(),
  computeScaleTarget: vi.fn(),
}));

import { POST } from './route';
import { verifyCallbackSignature, computeScaleTarget } from '@/lib/stt-pool';

function reqWith(body: string): Request {
  return new Request('http://localhost/api/v1/stt/scale-target', {
    method: 'POST',
    body,
    headers: { 'x-stt-signature': 'sig', 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  vi.mocked(verifyCallbackSignature).mockReset();
  vi.mocked(computeScaleTarget).mockReset();
});

describe('POST /api/v1/stt/scale-target', () => {
  it('서명 실패 — 403', async () => {
    vi.mocked(verifyCallbackSignature).mockReturnValue(false);
    const res = await POST(reqWith('{}'));
    expect(res.status).toBe(403);
  });

  it('서명 통과 — 희망 집합 반환', async () => {
    vi.mocked(verifyCallbackSignature).mockReturnValue(true);
    vi.mocked(computeScaleTarget).mockResolvedValue({
      enabled: true,
      running: ['daglo-1', 'daglo-2'],
      desiredCount: 2,
      activeClasses: 4,
    });
    const res = await POST(reqWith('{}'));
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: { running: string[] } };
    expect(json.data.running).toEqual(['daglo-1', 'daglo-2']);
  });
});
