'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';

interface UnreadCount {
  channelId: string;
  unreadCount: number;
}

export function useUnreadCounts(classId: string | null, activeChannelId: string | null, socket: Socket | null) {
  const [counts, setCounts] = useState<Map<string, number>>(new Map());
  // 첫 fetch 완료 여부. false면 호출처가 badge 미렌더로 0→N flash 차단.
  const [loaded, setLoaded] = useState(false);
  const lastReadRef = useRef<Map<string, string>>(new Map());

  // 안읽은 수 조회
  const fetchUnread = useCallback(async () => {
    if (!classId) { setLoaded(true); return; }
    const res = await fetch(`/api/v1/classes/${classId}/unread`);
    if (!res.ok) { setLoaded(true); return; }
    const json = await res.json() as { data: UnreadCount[] };
    const map = new Map<string, number>();
    for (const item of json.data) {
      map.set(item.channelId, item.unreadCount);
    }
    setCounts(map);
    setLoaded(true);
  }, [classId]);

  useEffect(() => {
    setLoaded(false);
    fetchUnread();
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

  return { unreadCounts: counts, markAsRead, loaded };
}
