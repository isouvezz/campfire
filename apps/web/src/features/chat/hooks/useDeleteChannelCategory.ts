'use client';
import { CHANNEL_CATEGORIES_REFETCH_EVENT } from './useChannelCategories';

async function del(id: string): Promise<{ ok: true }> {
  const res = await fetch(`/api/v1/channel-categories/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error?.message ?? `Delete failed (${res.status})`);
  }
  return res.json();
}

export function useDeleteChannelCategory(_classId: string) {
  const mutate = (id: string) => {
    del(id)
      .then(() => {
        // Channels' categoryId was reset to null server-side; refetch both lists.
        window.dispatchEvent(new CustomEvent(CHANNEL_CATEGORIES_REFETCH_EVENT));
        window.dispatchEvent(new CustomEvent('campfire:channels:refetch'));
      })
      .catch(() => {
        // caller can re-attempt; no automatic refetch on failure
      });
  };

  return { mutate };
}
