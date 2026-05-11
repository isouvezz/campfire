'use client';

import { useState, useCallback } from 'react';

export type ToggleFavoriteResult = {
  favorited: boolean;
  position: number;
};

export async function toggleFavorite(channelId: string): Promise<ToggleFavoriteResult> {
  const res = await fetch(`/api/v1/channels/${channelId}/favorite`, {
    method: 'POST',
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error?.message ?? `Favorite toggle failed (status ${res.status})`);
  }
  return json.data as ToggleFavoriteResult;
}

/**
 * Channel favorite toggle. On success dispatches `campfire:channels:refetch`
 * window event so the sidebar (AppShell) re-fetches the channels list and reflects
 * the new isFavorited state. Project does not use TanStack Query for channels —
 * AppShell manages channels via useState + raw fetch with this event-based refetch.
 *
 * Returns `{mutate, isPending, error}` for compatibility with existing call sites
 * that previously used useMutation.
 */
export function useChannelFavorite(_classId: string | null) {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const mutate = useCallback(async (channelId: string) => {
    setIsPending(true);
    setError(null);
    try {
      await toggleFavorite(channelId);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('campfire:channels:refetch'));
      }
    } catch (e) {
      setError(e instanceof Error ? e : new Error(String(e)));
    } finally {
      setIsPending(false);
    }
  }, []);

  return { mutate, isPending, error };
}
