import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import {
  normalizeMention, normalizeThread, normalizeDm, mergeActivityItems,
  type ActivityItem, type MentionApiItem, type ThreadApiItem, type DmApiItem,
} from '../lib/activity';
import { useBlockStore } from '../blockStore';
import { isMentionForUser, type MentionSignal } from './_lib';

export type ActivityTab = 'all' | 'dm' | 'mention' | 'thread';

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch failed: ${url}`);
  return res.json();
}

async function fetchMentions(classId: string): Promise<ActivityItem[]> {
  // 멘션 탭은 클래스 컨텍스트 필수 — 없으면(글로벌 DM 라우트 등) 빈 목록으로 디그레이드.
  if (!classId) return [];
  // classId를 서버로 보내 take:limit이 클래스 내부에서 적용되게(멀티클래스 누락 M4 수정).
  // 서버가 스코프하므로 클라 .filter(classId) 불필요.
  const j = await fetchJson<{ data: MentionApiItem[] }>(`/api/v1/mentions?limit=50&classId=${encodeURIComponent(classId)}`);
  return j.data.map((m) => normalizeMention(m));
}
async function fetchThreads(classId: string): Promise<ActivityItem[]> {
  // 클래스 컨텍스트가 없으면(글로벌 DM 라우트 등) 스레드는 빈 목록으로 디그레이드 — classId= 빈값 호출은 400.
  if (!classId) return [];
  const j = await fetchJson<{ data: ThreadApiItem[] }>(`/api/v1/activity/threads?classId=${encodeURIComponent(classId)}`);
  return j.data.map(normalizeThread);
}
async function fetchDms(): Promise<ActivityItem[]> {
  // /dm 실패는 DM 소스 전체 실패(상위 allSettled가 처리). /unread 실패는 부분 디그레이드 —
  // DM 목록은 그대로 두고 unread만 false로 떨어뜨려 한 엔드포인트가 DM 탭 전체를 죽이지 않게.
  const dmRes = await fetchJson<{ data: Array<Omit<DmApiItem, 'unread'>> }>('/api/v1/dm');
  let unreadByCh = new Map<string, number>();
  try {
    const unreadRes = await fetchJson<{ data: { channelId: string; mentionCount: number }[] }>('/api/v1/unread');
    unreadByCh = new Map(unreadRes.data.map((u) => [u.channelId, u.mentionCount]));
  } catch { /* unread 미상 → 모든 DM unread=false 폴백 */ }
  return dmRes.data.map((d) => normalizeDm({ ...d, unread: (unreadByCh.get(d.channelId) ?? 0) > 0 }));
}

type Sources = { mentions: ActivityItem[]; threads: ActivityItem[]; dm: ActivityItem[] };

export function useActivityFeed({
  tab, classId, enabled, socket, currentUserId,
}: {
  tab: ActivityTab; classId: string; enabled: boolean;
  socket?: Socket | null; currentUserId?: string;
}) {
  const [sources, setSources] = useState<Sources | null>(null);
  // 초기 true: enabled 호출자(허브)가 즉시 load()를 발화하므로, 패시브 이펙트가 돌기 전 첫 페인트에서
  // sources=null→items=[]을 '활동 없음'으로 깜빡이지 않게 한다(L6).
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(false);
  const sourcesRef = useRef(sources);
  sourcesRef.current = sources;

  const load = useCallback(async () => {
    // 최초 로드에만 로딩 표시; 백그라운드 갱신은 조용히(stale-while-revalidate)
    if (!sourcesRef.current) setIsLoading(true);
    // 소스별 디그레이드 — 한 엔드포인트 실패가 피드 전체를 죽이지 않게. 실패한 소스는 직전 값 유지.
    const [mRes, tRes, dRes] = await Promise.allSettled([
      fetchMentions(classId), fetchThreads(classId), fetchDms(),
    ]);
    const prev = sourcesRef.current;
    const pick = (
      res: PromiseSettledResult<ActivityItem[]>,
      fallback: ActivityItem[],
    ): ActivityItem[] => (res.status === 'fulfilled' ? res.value : fallback);
    setSources({
      mentions: pick(mRes, prev?.mentions ?? []),
      threads: pick(tRes, prev?.threads ?? []),
      dm: pick(dRes, prev?.dm ?? []),
    });
    // 세 소스가 전부 실패한 경우에만 total failure로 간주(재시도 UI). 부분 성공은 렌더.
    const allRejected = [mRes, tRes, dRes].every((r) => r.status === 'rejected');
    setError(allRejected);
    setIsLoading(false);
  }, [classId]);

  // 소켓/윈도우 이벤트 구동 재조회를 300ms trailing-debounce로 합친다 — @all 공지·연속 DM 등
  // 메시지 버스트에서 다수의 겹치는 load()(각 1~3 fetch)가 쌓이는 fetch 증폭을 막는다(루프는 아니나 낭비).
  // 초기 mount load()는 즉시(아래 enabled 이펙트) — 첫 페인트는 지연 없이 받아야 한다.
  const scheduleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleLoad = useCallback(() => {
    if (scheduleRef.current) clearTimeout(scheduleRef.current);
    scheduleRef.current = setTimeout(() => { load(); }, 300);
  }, [load]);
  // 언마운트/비활성 시 대기 중인 타이머 정리 — setState-after-unmount·타이머 누수 방지.
  useEffect(() => () => { if (scheduleRef.current) clearTimeout(scheduleRef.current); }, []);

  useEffect(() => { if (enabled) load(); }, [enabled, load]);

  useEffect(() => {
    if (!enabled) return;
    const refresh = () => scheduleLoad();
    window.addEventListener('thread-replied', refresh);
    // 다른 경로(채널 뷰 등)에서 멘션을 읽으면 목록도 조용히 재조회해 isRead 일관성 유지(stale-while-revalidate).
    window.addEventListener('campfire:read-mentions-changed', refresh);
    return () => {
      window.removeEventListener('thread-replied', refresh);
      window.removeEventListener('campfire:read-mentions-changed', refresh);
    };
  }, [enabled, scheduleLoad]);

  // 다른 채널의 새 멘션/DM도 열린 목록에 즉시 반영 — 헤더 뱃지(useActivityUnreadBadge)와 동일 신호로 동기화.
  useEffect(() => {
    if (!enabled || !socket) return;
    const onMsg = (payload: MentionSignal & { channelId: string }) => {
      if (isMentionForUser(payload, currentUserId ?? null)) scheduleLoad();
    };
    socket.on('chat:message:received', onMsg);
    return () => { socket.off('chat:message:received', onMsg); };
  }, [enabled, socket, currentUserId, scheduleLoad]);

  // reconnect 시 재동기화 — 끊긴 동안 생성된 멘션/DM/스레드답글 복원.
  useEffect(() => {
    if (!enabled || !socket) return;
    const onConnect = () => scheduleLoad();
    socket.on('connect', onConnect);
    return () => { socket.off('connect', onConnect); };
  }, [enabled, socket, scheduleLoad]);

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
    // DM은 notification이 아니라 채널 lastReadAt 기반(/unread)이라 채널 read를 영속화해야
    // 헤더 뱃지(useActivityUnreadBadge의 DM 카운트)가 실제로 떨어진다. 영속화 안 하면 목록은
    // 낙관적으로 비지만 배지는 그대로 남고 재조회 시 목록에 재등장한다(TASK-6241).
    let persisted = ids.length > 0;
    if (item.type === 'dm' && item.lastMessageId) {
      await fetch(`/api/v1/channels/${item.channelId}/read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messageId: item.lastMessageId }),
      }).catch(() => {});
      persisted = true;
    }
    // 읽음 영속화 후 헤더 뱃지·다른 뷰가 즉시 재동기화하도록 알림(badge는 refetch, feed는 조용히 reconcile).
    // markRead→이벤트→load는 setSources만 하고 markRead를 부르지 않으므로 루프 없음.
    if (persisted) window.dispatchEvent(new Event('campfire:read-mentions-changed'));
  }, []);

  return { items, isLoading, error, reload: load, markRead };
}
