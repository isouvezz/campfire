'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import { isMentionForUser, type MentionSignal } from './_lib';

interface UnreadSignal {
  channelId: string;
  hasUnread: boolean;
  mentionCount: number;
}

type IncomingMessage = MentionSignal & { channelId: string; id: string; skipUnread?: boolean };

/**
 * 사이드바 안읽음 신호 — 슬랙/디스코드 방식으로 둘로 분리:
 * - `hasUnread`: 안읽은 메시지가 하나라도 있으면 true → 흰색/볼드 하이라이트.
 * - `mentionCounts`: 내가 멘션된(그룹/@all/@user) 수 + DM 전수 → 빨강 카운트 배지.
 *
 * 읽음 진실원천은 서버 `lastReadAt` 하나. 채널 열면(markAsRead) 둘 다 0으로.
 * 멘션 카운트 증가는 **서버 권위 신호**(payload의 mentionedUserIds/mentionsEveryone/isDirectMessage)로만 — 이름 문자열 매칭 금지.
 */
export function useUnreadCounts(
  activeChannelId: string | null,
  socket: Socket | null,
  currentUserId: string | null,
) {
  const [mentionCounts, setMentionCounts] = useState<Map<string, number>>(new Map());
  const [hasUnread, setHasUnread] = useState<Map<string, boolean>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const lastReadRef = useRef<Map<string, string>>(new Map());
  const activeChannelIdRef = useRef(activeChannelId);
  const currentUserIdRef = useRef(currentUserId);
  currentUserIdRef.current = currentUserId;

  const fetchUnread = useCallback(async () => {
    const res = await fetch(`/api/v1/unread`);
    if (!res.ok) { setLoaded(true); return; }
    const json = await res.json() as { data: UnreadSignal[] };
    const mentions = new Map<string, number>();
    const unread = new Map<string, boolean>();
    for (const item of json.data) {
      if (item.mentionCount > 0) mentions.set(item.channelId, item.mentionCount);
      if (item.hasUnread) unread.set(item.channelId, true);
    }
    setMentionCounts(mentions);
    setHasUnread(unread);
    setLoaded(true);
  }, []);

  useEffect(() => {
    activeChannelIdRef.current = activeChannelId;
  }, [activeChannelId]);

  useEffect(() => {
    void fetchUnread();
  }, [fetchUnread]);

  // reconnect 시 재동기화 — 끊긴 동안 놓친 메시지의 신호 복원(누적 increment 드리프트 교정).
  useEffect(() => {
    if (!socket) return;
    const onReconnect = () => { void fetchUnread(); };
    socket.on('connect', onReconnect);
    return () => { socket.off('connect', onReconnect); };
  }, [socket, fetchUnread]);

  // 탭 복귀 시 재동기화.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') void fetchUnread();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [fetchUnread]);

  // 허브에서 멘션/스레드를 읽으면(campfire:read-mentions-changed) 사이드바도 재조회 →
  // isRead 기반 mentionCount가 즉시 감소(슬랙식 양방향 동기화). markAsRead의 self-dispatch(#4)와
  // @all 버스트가 겹쳐도 300ms trailing-debounce로 합쳐 fetch 증폭/스톰을 막는다.
  const refetchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const onReadChanged = () => {
      if (refetchDebounceRef.current) clearTimeout(refetchDebounceRef.current);
      refetchDebounceRef.current = setTimeout(() => { void fetchUnread(); }, 300);
    };
    window.addEventListener('campfire:read-mentions-changed', onReadChanged);
    return () => {
      window.removeEventListener('campfire:read-mentions-changed', onReadChanged);
      if (refetchDebounceRef.current) clearTimeout(refetchDebounceRef.current);
    };
  }, [fetchUnread]);

  // 새 메시지 수신 — 활성 채널 제외. hasUnread는 항상, mentionCount는 권위 멘션 신호일 때만.
  useEffect(() => {
    if (!socket) return;

    function handleNewMessage(payload: IncomingMessage) {
      // 강의 개폐 시스템 메시지(강의 봇)는 unread/멘션 신호를 만들지 않는다.
      if (payload.skipUnread) return;
      if (payload.channelId === activeChannelIdRef.current) return;
      setHasUnread((prev) => {
        if (prev.get(payload.channelId)) return prev;
        const next = new Map(prev);
        next.set(payload.channelId, true);
        return next;
      });
      if (isMentionForUser(payload, currentUserIdRef.current)) {
        setMentionCounts((prev) => {
          const next = new Map(prev);
          next.set(payload.channelId, (prev.get(payload.channelId) ?? 0) + 1);
          return next;
        });
      }
    }

    socket.on('chat:message:received', handleNewMessage);
    return () => { socket.off('chat:message:received', handleNewMessage); };
  }, [socket]);

  // 활성 채널 변경 시 읽음 처리 — 두 신호 모두 클리어 + lastReadAt 저장(단일 read 원천).
  const markAsRead = useCallback(async (channelId: string, messageId: string) => {
    if (lastReadRef.current.get(channelId) === messageId) return;
    lastReadRef.current.set(channelId, messageId);

    setMentionCounts((prev) => {
      if (!prev.has(channelId)) return prev;
      const next = new Map(prev);
      next.delete(channelId);
      return next;
    });
    setHasUnread((prev) => {
      if (!prev.has(channelId)) return prev;
      const next = new Map(prev);
      next.delete(channelId);
      return next;
    });

    await fetch(`/api/v1/channels/${channelId}/read`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messageId }),
    }).catch(() => { /* read mark fail - non-critical */ });

    // 채널 읽음 = /read 라우트가 인라인 멘션 알림도 isRead=true 처리 → 허브 뱃지·목록
    // (useActivityUnreadBadge/useActivityFeed)이 재조회해 반영하도록 알림. self-listener(#3)도
    // 같이 발화하지만 debounce로 합쳐져 무해(fetchUnread는 markAsRead를 부르지 않아 루프 없음).
    window.dispatchEvent(new Event('campfire:read-mentions-changed'));
  }, []);

  return { mentionCounts, hasUnread, markAsRead, loaded };
}
