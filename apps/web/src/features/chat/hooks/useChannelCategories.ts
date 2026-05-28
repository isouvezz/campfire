'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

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
  // 클래스 전환 시 옛 classId의 응답이 늦게 도착해 새 클래스 카테고리를 덮어 깜빡이는 것 방지.
  // 현재 classId와 다른 요청의 결과는 무시한다.
  const classIdRef = useRef(classId);
  classIdRef.current = classId;

  const refetch = useCallback(async () => {
    if (!classId) return;
    try {
      const json = await fetchCategories(classId);
      if (classIdRef.current !== classId) return;
      setData(json);
    } catch {
      if (classIdRef.current !== classId) return;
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
