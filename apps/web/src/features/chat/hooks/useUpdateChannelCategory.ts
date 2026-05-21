'use client';
import { CHANNEL_CATEGORIES_REFETCH_EVENT } from './useChannelCategories';

interface UpdateInput {
  id: string;
  name?: string;
  position?: number;
}

async function update({ id, name, position }: UpdateInput): Promise<{ category: { id: string } }> {
  const body: Record<string, unknown> = {};
  if (name !== undefined) body['name'] = name;
  if (position !== undefined) body['position'] = position;
  const res = await fetch(`/api/v1/channel-categories/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const respBody = await res.json().catch(() => ({}));
    throw new Error(respBody.error?.message ?? `Update failed (${res.status})`);
  }
  return res.json();
}

export function useUpdateChannelCategory(_classId: string) {
  const mutate = (input: UpdateInput) => {
    update(input)
      .then(() => {
        window.dispatchEvent(new CustomEvent(CHANNEL_CATEGORIES_REFETCH_EVENT));
      })
      .catch(() => {
        // surfacing is the caller's responsibility; refetch not needed on failure
      });
  };

  return { mutate };
}
