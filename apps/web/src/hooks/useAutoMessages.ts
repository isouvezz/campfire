import { useCallback, useEffect, useState } from 'react';
import type { AutoMessageDto } from '@campfire/shared';

export function useAutoMessages(classId: string) {
  const [data, setData] = useState<AutoMessageDto[]>([]);
  const [loading, setLoading] = useState(true);

  const reload = useCallback(async () => {
    setLoading(true);
    const res = await fetch(`/api/v1/classes/${classId}/auto-messages`);
    if (res.ok) {
      const json = await res.json();
      setData(json.data ?? []);
    }
    setLoading(false);
  }, [classId]);

  useEffect(() => { void reload(); }, [reload]);

  const create = useCallback(async (body: { channelId: string; cron: string; content: string; enabled?: boolean }) => {
    const res = await fetch(`/api/v1/classes/${classId}/auto-messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message ?? '생성 실패');
    await reload();
    return json.data.autoMessage as AutoMessageDto;
  }, [classId, reload]);

  const update = useCallback(async (id: string, body: Partial<{ channelId: string; cron: string; content: string; enabled: boolean }>) => {
    const res = await fetch(`/api/v1/classes/${classId}/auto-messages/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json?.error?.message ?? '수정 실패');
    await reload();
    return json.data.autoMessage as AutoMessageDto;
  }, [classId, reload]);

  const remove = useCallback(async (id: string) => {
    const res = await fetch(`/api/v1/classes/${classId}/auto-messages/${id}`, { method: 'DELETE' });
    if (!res.ok && res.status !== 204) {
      const j = await res.json().catch(() => null);
      throw new Error(j?.error?.message ?? '삭제 실패');
    }
    await reload();
  }, [classId, reload]);

  return { data, loading, create, update, remove, reload };
}
