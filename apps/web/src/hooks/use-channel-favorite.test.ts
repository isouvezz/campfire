import { describe, it, expect, vi, beforeEach } from 'vitest';
import { toggleFavorite } from './use-channel-favorite';

describe('toggleFavorite', () => {
  beforeEach(() => {
    global.fetch = vi.fn();
  });

  it('POSTs to channel favorite endpoint', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { favorited: true, position: 3 } })),
    );
    const result = await toggleFavorite('ch-1');
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/v1/channels/ch-1/favorite',
      expect.objectContaining({ method: 'POST' }),
    );
    expect(result).toEqual({ favorited: true, position: 3 });
  });

  it('throws on non-ok response with error message', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message: 'forbidden' } }), { status: 403 }),
    );
    await expect(toggleFavorite('ch-1')).rejects.toThrow('forbidden');
  });

  it('throws generic when no error message', async () => {
    vi.mocked(global.fetch).mockResolvedValueOnce(new Response('{}', { status: 500 }));
    await expect(toggleFavorite('ch-1')).rejects.toThrow();
  });
});
