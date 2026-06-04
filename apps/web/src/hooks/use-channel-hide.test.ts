import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { hideChannel, unhideChannel } from './use-channel-hide';

beforeEach(() => { vi.restoreAllMocks(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe('hideChannel', () => {
  it('POST /channels/:id/hide 호출', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { ok: true } }) });
    vi.stubGlobal('fetch', fetchMock);
    await hideChannel('ch-1');
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/channels/ch-1/hide', { method: 'POST' });
  });

  it('실패 응답이면 throw', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({}) }));
    await expect(hideChannel('ch-1')).rejects.toThrow();
  });
});

describe('unhideChannel', () => {
  it('DELETE /channels/:id/hide 호출', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ data: { ok: true } }) });
    vi.stubGlobal('fetch', fetchMock);
    await unhideChannel('ch-1');
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/channels/ch-1/hide', { method: 'DELETE' });
  });
});
