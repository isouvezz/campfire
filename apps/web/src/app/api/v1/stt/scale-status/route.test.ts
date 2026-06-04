import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('@/lib/stt-pool', () => ({
  verifyCallbackSignature: vi.fn(),
  markDagloUp: vi.fn(),
  markDagloDown: vi.fn(),
}));

import { POST } from './route';
import { verifyCallbackSignature, markDagloUp, markDagloDown } from '@/lib/stt-pool';

function reqWith(body: string): Request {
  return new Request('http://localhost/api/v1/stt/scale-status', {
    method: 'POST',
    body,
    headers: { 'x-stt-signature': 'sig', 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  vi.mocked(verifyCallbackSignature).mockReset().mockReturnValue(true);
  vi.mocked(markDagloUp).mockReset().mockResolvedValue(undefined);
  vi.mocked(markDagloDown).mockReset().mockResolvedValue(undefined);
});

describe('POST /api/v1/stt/scale-status', () => {
  it('서명 실패 — 403', async () => {
    vi.mocked(verifyCallbackSignature).mockReturnValue(false);
    const res = await POST(reqWith('{}'));
    expect(res.status).toBe(403);
  });

  it('up/down 보고 — 각각 mark 호출', async () => {
    const body = JSON.stringify({
      statuses: [
        { dagloId: 'daglo-2', status: 'up' },
        { dagloId: 'daglo-3', status: 'down' },
      ],
    });
    const res = await POST(reqWith(body));
    expect(res.status).toBe(200);
    expect(markDagloUp).toHaveBeenCalledWith('daglo-2');
    expect(markDagloDown).toHaveBeenCalledWith('daglo-3');
    const json = (await res.json()) as { data: { updated: number } };
    expect(json.data.updated).toBe(2);
  });

  it('잘못된 status 값은 무시', async () => {
    const body = JSON.stringify({ statuses: [{ dagloId: 'daglo-2', status: 'weird' }] });
    const res = await POST(reqWith(body));
    expect(res.status).toBe(200);
    expect(markDagloUp).not.toHaveBeenCalled();
    expect(markDagloDown).not.toHaveBeenCalled();
  });
});
