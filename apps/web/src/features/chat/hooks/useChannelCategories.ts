'use client';
import { useCallback, useEffect, useState } from 'react';

export interface ChannelCategory {
  id: string;
  name: string;
  position: number;
  createdAt: string;
  updatedAt: string;
}

export const CHANNEL_CATEGORIES_REFETCH_EVENT = 'campfire:channel-categories:refetch';

async function fetchCategories(classId: string): Promise<{ categories: ChannelCategory[] }> {
  const res = await fetch(`/api/v1/classes/${classId}/channel-categories`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error?.message ?? `Failed (${res.status})`);
  }
  return res.json();
}

export function useChannelCategories(classId: string) {
  const [data, setData] = useState<{ categories: ChannelCategory[] } | undefined>(undefined);

  const refetch = useCallback(async () => {
    if (!classId) return;
    try {
      const json = await fetchCategories(classId);
      setData(json);
    } catch {
      setData({ categories: [] });
    }
  }, [classId]);

  useEffect(() => {
    void refetch();
    const handler = () => void refetch();
    window.addEventListener(CHANNEL_CATEGORIES_REFETCH_EVENT, handler);
    return () => window.removeEventListener(CHANNEL_CATEGORIES_REFETCH_EVENT, handler);
  }, [refetch]);

  return { data, refetch };
}
