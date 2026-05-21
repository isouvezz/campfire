'use client';
import { useState } from 'react';
import { CHANNEL_CATEGORIES_REFETCH_EVENT } from './useChannelCategories';

async function create(classId: string, name: string): Promise<{ category: { id: string; name: string; position: number } }> {
  const res = await fetch(`/api/v1/classes/${classId}/channel-categories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error?.message ?? `Create failed (${res.status})`);
  }
  return res.json();
}

export function useCreateChannelCategory(classId: string) {
  const [isPending, setIsPending] = useState(false);

  const mutateAsync = async (name: string) => {
    setIsPending(true);
    try {
      const result = await create(classId, name);
      window.dispatchEvent(new CustomEvent(CHANNEL_CATEGORIES_REFETCH_EVENT));
      return result;
    } finally {
      setIsPending(false);
    }
  };

  return { mutateAsync, isPending };
}
