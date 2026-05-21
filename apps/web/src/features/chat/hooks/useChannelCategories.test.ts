// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { useChannelCategories } from './useChannelCategories';

describe('useChannelCategories', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns categories list on 200', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        categories: [
          { id: 'c-1', name: 'Week 1', position: 0, createdAt: '2026-01-01', updatedAt: '2026-01-01' },
        ],
      }),
    }) as unknown as typeof fetch;

    const { result } = renderHook(() => useChannelCategories('cls-1'));
    await waitFor(() => expect(result.current.data?.categories.length).toBe(1));
  });

  it('falls back to empty list on fetch failure', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ error: { code: 'INTERNAL', message: 'bad' } }),
    }) as unknown as typeof fetch;

    const { result } = renderHook(() => useChannelCategories('cls-1'));
    await waitFor(() => expect(result.current.data?.categories).toEqual([]));
  });
});
