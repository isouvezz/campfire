import { useCallback, useEffect, useState } from 'react';
import {
  normalizeMention, normalizeThread, normalizeDm, mergeActivityItems,
  type ActivityItem, type MentionApiItem, type ThreadApiItem, type DmApiItem,
} from '../lib/activity';

export type ActivityTab = 'all' | 'dm' | 'mention' | 'thread';

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch failed: ${url}`);
  return res.json();
}

async function fetchMentions(classId: string): Promise<ActivityItem[]> {
  const j = await fetchJson<{ data: MentionApiItem[] }>('/api/v1/mentions?limit=50');
  return j.data.filter((m) => m.classId === classId).map((m) => normalizeMention(m));
}
async function fetchThreads(classId: string): Promise<ActivityItem[]> {
  // 클래스 컨텍스트가 없으면(글로벌 DM 라우트 등) 스레드는 빈 목록으로 디그레이드 — classId= 빈값 호출은 400.
  if (!classId) return [];
  const j = await fetchJson<{ data: ThreadApiItem[] }>(`/api/v1/activity/threads?classId=${encodeURIComponent(classId)}`);
  return j.data.map(normalizeThread);
}
async function fetchDms(): Promise<ActivityItem[]> {
  const [dmRes, unreadRes] = await Promise.all([
    fetchJson<{ data: Array<Omit<DmApiItem, 'unread'>> }>('/api/v1/dm'),
    fetchJson<{ data: { channelId: string; mentionCount: number }[] }>('/api/v1/unread'),
  ]);
  const unreadByCh = new Map(unreadRes.data.map((u) => [u.channelId, u.mentionCount]));
  return dmRes.data.map((d) => normalizeDm({ ...d, unread: (unreadByCh.get(d.channelId) ?? 0) > 0 }));
}

export function useActivityFeed({ tab, classId, enabled }: { tab: ActivityTab; classId: string; enabled: boolean }) {
  const [items, setItems] = useState<ActivityItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true); setError(false);
    try {
      let result: ActivityItem[];
      if (tab === 'mention') result = await fetchMentions(classId);
      else if (tab === 'thread') result = await fetchThreads(classId);
      else if (tab === 'dm') result = await fetchDms();
      else {
        const [m, t, d] = await Promise.all([fetchMentions(classId), fetchThreads(classId), fetchDms()]);
        result = mergeActivityItems([m, t, d]);
      }
      setItems(result);
    // 에러 상세는 의도적으로 버림 — 소비자는 boolean error로 재시도 UI만 노출.
    } catch { setError(true); }
    finally { setIsLoading(false); }
  }, [tab, classId]);

  useEffect(() => { if (enabled) load(); }, [enabled, load]);

  useEffect(() => {
    if (!enabled) return;
    const refresh = () => load();
    window.addEventListener('thread-replied', refresh);
    return () => window.removeEventListener('thread-replied', refresh);
  }, [enabled, load]);

  const markRead = useCallback(async (item: ActivityItem) => {
    setItems((prev) => prev.map((i) => (i === item ? { ...i, unread: false } : i)));
    const ids: string[] = [];
    if (item.type === 'mention' && item.notificationId) ids.push(item.notificationId);
    if (item.type === 'thread') ids.push(...item.unreadNotificationIds);
    await Promise.all(ids.map((id) => fetch(`/api/v1/notifications/${id}/read`, { method: 'PATCH' }).catch(() => {})));
  }, []);

  return { items, isLoading, error, reload: load, markRead };
}
