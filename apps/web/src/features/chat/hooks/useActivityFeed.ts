import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  normalizeMention, normalizeThread, normalizeDm, mergeActivityItems,
  type ActivityItem, type MentionApiItem, type ThreadApiItem, type DmApiItem,
} from '../lib/activity';
import { useBlockStore } from '../blockStore';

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

type Sources = { mentions: ActivityItem[]; threads: ActivityItem[]; dm: ActivityItem[] };

export function useActivityFeed({ tab, classId, enabled }: { tab: ActivityTab; classId: string; enabled: boolean }) {
  const [sources, setSources] = useState<Sources | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(false);
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;

  const load = useCallback(async () => {
    setError(false);
    // 최초 로드에만 로딩 표시; 백그라운드 갱신은 조용히(stale-while-revalidate)
    if (!sourcesRef.current) setIsLoading(true);
    try {
      const [m, t, d] = await Promise.all([fetchMentions(classId), fetchThreads(classId), fetchDms()]);
      setSources({ mentions: m, threads: t, dm: d });
    // 에러 상세는 의도적으로 버림 — 소비자는 boolean error로 재시도 UI만 노출.
    } catch { setError(true); }
    finally { setIsLoading(false); }
  }, [classId]);

  useEffect(() => { if (enabled) load(); }, [enabled, load]);

  useEffect(() => {
    if (!enabled) return;
    const refresh = () => load();
    window.addEventListener('thread-replied', refresh);
    // 다른 경로(채널 뷰 등)에서 멘션을 읽으면 목록도 조용히 재조회해 isRead 일관성 유지(stale-while-revalidate).
    window.addEventListener('campfire:read-mentions-changed', refresh);
    return () => {
      window.removeEventListener('thread-replied', refresh);
      window.removeEventListener('campfire:read-mentions-changed', refresh);
    };
  }, [enabled, load]);

  const blockedUserIds = useBlockStore((s) => s.blockedUserIds);

  const items = useMemo<ActivityItem[]>(() => {
    if (!sources) return [];
    // 클라 방어선(서버측이 1차) — 차단한 사용자의 항목을 한 번 더 거른다(badge/list 일관성).
    const blocked = new Set(blockedUserIds);
    const notBlocked = (i: ActivityItem) => {
      if (i.type === 'mention') return !blocked.has(i.author.id);
      if (i.type === 'thread') return !blocked.has(i.root.userId);
      return !blocked.has(i.otherUser.id);
    };
    const mentions = sources.mentions.filter(notBlocked);
    const threads = sources.threads.filter(notBlocked);
    const dm = sources.dm.filter(notBlocked);
    if (tab === 'mention') return mentions;
    if (tab === 'thread') return threads;
    if (tab === 'dm') return dm;
    return mergeActivityItems([mentions, threads, dm]);
  }, [sources, tab, blockedUserIds]);

  const markRead = useCallback(async (item: ActivityItem) => {
    // sources의 3배열에서 동일 객체를 unread=false로 (items는 sources 객체를 그대로 참조하므로 identity 매칭 유효)
    setSources((cur) => {
      if (!cur) return cur;
      const upd = (arr: ActivityItem[]) => arr.map((i) => (i === item ? { ...i, unread: false } : i));
      return { mentions: upd(cur.mentions), threads: upd(cur.threads), dm: upd(cur.dm) };
    });
    const ids: string[] = [];
    if (item.type === 'mention' && item.notificationId) ids.push(item.notificationId);
    if (item.type === 'thread') ids.push(...item.unreadNotificationIds);
    await Promise.all(ids.map((id) => fetch(`/api/v1/notifications/${id}/read`, { method: 'PATCH' }).catch(() => {})));
  }, []);

  return { items, isLoading, error, reload: load, markRead };
}
