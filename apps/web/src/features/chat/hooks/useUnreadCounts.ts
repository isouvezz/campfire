'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';

interface UnreadCount {
  channelId: string;
  unreadCount: number;
}

export function useUnreadCounts(activeChannelId: string | null, socket: Socket | null) {
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  // 첫 fetch 완료 여부. false면 호출처가 badge 미렌더로 0→N flash 차단.
  const [loaded, setLoaded] = useState(false);
  const lastReadRef = useRef<Map<string, string>>(new Map());

  // 안읽은 수 조회 — 전역(클래스 무관). 글로벌 DM·클래스 전환에도 카운트 유지.
  const fetchUnread = useCallback(async () => {
    const res = await fetch(`/api/v1/unread`);
    if (!res.ok) { setLoaded(true); return; }
    const json = await res.json() as { data: UnreadCount[] };
    const map = new Map<string, number>();
    for (const item of json.data) {
      map.set(item.channelId, item.unreadCount);
    }
    setCounts(map);
    setLoaded(true);
  }, []);

  useEffect(() => {
    fetchUnread();
  }, [fetchUnread]);

  // reconnect 시 재동기화 — 소켓이 끊긴 동안(ping timeout 등) 놓친 메시지의 unread 복원.
  // 이게 없으면 "시간 지나면 카운트가 안 뜨는" 증상이 난다.
  useEffect(() => {
    if (!socket) return;
    const onReconnect = () => { void fetchUnread(); };
    socket.on('connect', onReconnect);
    return () => { socket.off('connect', onReconnect); };
  }, [socket, fetchUnread]);

  // 탭 복귀 시 재동기화 — 백그라운드에서 소켓이 살아있어도 브라우저가 이벤트를 throttle해
  // 놓칠 수 있으므로, 다시 보일 때 전역 unread를 재조회.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void fetchUnread();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [fetchUnread]);

  // 새 메시지 수신 시 안읽은 수 증가 (활성 채널 제외)
  useEffect(() => {
    if (!socket) return;

    function handleNewMessage(payload: { channelId: string; id: string }) {
      if (payload.channelId === activeChannelId) return;
      setCounts((prev) => {
        const next = new Map(prev);
        next.set(payload.channelId, (prev.get(payload.channelId) ?? 0) + 1);
        return next;
      });
    }

    socket.on('chat:message:received', handleNewMessage);
    return () => { socket.off('chat:message:received', handleNewMessage); };
  }, [socket, activeChannelId]);

  const markAsUnread = useCallback(async (channelId: string, messageId: string) => {
    await fetch(`/api/v1/channels/${channelId}/read`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId, unread: true }),
    }).catch(() => {});
    lastReadRef.current.delete(channelId);
    fetchUnread();
  }, [fetchUnread]);

  // 활성 채널 변경 시 읽음 처리
  const markAsRead = useCallback(async (channelId: string, messageId: string) => {
    if (lastReadRef.current.get(channelId) === messageId) return;
    lastReadRef.current.set(channelId, messageId);

    setCounts((prev) => {
      const next = new Map(prev);
      next.set(channelId, 0);
      return next;
    });

    await fetch(`/api/v1/channels/${channelId}/read`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId }),
    }).catch(() => { /* read mark fail - non-critical */ });
  }, []);

  return { unreadCounts: counts, markAsRead, markAsUnread, loaded };
}
