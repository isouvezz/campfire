'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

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
 * Channel favorite toggle mutation with optimistic UI.
 * On success, invalidates the channels query for the class so the sidebar updates.
 */
export function useChannelFavorite(classId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (channelId: string) => toggleFavorite(channelId),
    onSuccess: () => {
      if (classId) {
        void queryClient.invalidateQueries({ queryKey: ['channels', classId] });
      }
    },
  });
}
