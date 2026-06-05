'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Socket } from 'socket.io-client';
import { useToast } from '@/components/ui/Toast';
import { isChannelMuted } from '@/lib/notification-settings';
import type { ThreadReplyNotificationPayload } from '@campfire/shared';

export interface ThreadReplyNotification {
  notificationId: string;
  messageId: string;
  parentMessageId: string;
  channelId: string;
  classId: string | null;
  channelType: string;
  parentAuthorName: string;
  replyAuthor: { id: string; name: string; avatarUrl: string | null };
  replyPreview: string;
  createdAt: string;
  isRead: boolean;
}

interface UseThreadReplyNotificationsResult {
  notifications: ThreadReplyNotification[];
  unreadCount: number;
  unreadByChannel: Map<string, number>;
  /** 첫 fetch 완료 여부. false면 호출처가 badge 미렌더로 0→N flash 차단. */
  loaded: boolean;
  navigateToReply: (n: ThreadReplyNotification) => Promise<void>;
  markRead: (notificationId: string) => Promise<void>;
  markChannelRead: (channelId: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  refresh: () => Promise<void>;
}

export function useThreadReplyNotifications(
  socket: Socket | null,
  currentUserId: string | undefined,
): UseThreadReplyNotificationsResult {
  const [notifications, setNotifications] = useState<ThreadReplyNotification[]>([]);
  const [loaded, setLoaded] = useState(false);
  const { toast } = useToast();
  const router = useRouter();
  const fetchedRef = useRef(false);

  const fetchNotifications = useCallback(async () => {
    const res = await fetch('/api/v1/notifications?limit=50');
    if (!res.ok) { setLoaded(true); return; }
    const json = await res.json() as {
      data: Array<{
        id: string;
        type: string;
        isRead: boolean;
        channelId: string;
        classId: string | null;
        createdAt: string;
        message: {
          id: string;
          content: string;
          parentMessageId: string | null;
          author: { id: string; name: string; avatarUrl: string | null };
          channel: { id: string; name: string; classId: string; type: string };
        };
      }>;
    };
    // GROUP_MENTION 알림은 NotificationInbox에서 mention kind로 별도 표시되므로
    // thread reply notification에서는 type=THREAD_REPLY만 필터링.
    setNotifications(
      json.data
        .filter((n) => n.type === 'THREAD_REPLY')
        .map((n) => ({
          notificationId: n.id,
          messageId: n.message.id,
          parentMessageId: n.message.parentMessageId ?? '',
          channelId: n.channelId,
          classId: n.classId,
          channelType: n.message.channel.type,
          parentAuthorName: '',
          replyAuthor: n.message.author,
          replyPreview: n.message.content.slice(0, 80),
          createdAt: n.createdAt,
          isRead: n.isRead,
        })),
    );
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!currentUserId || fetchedRef.current) return;
    fetchedRef.current = true;
    void fetchNotifications();
  }, [currentUserId, fetchNotifications]);

  // reconnect 시 재동기화 — 소켓 끊긴 동안 생성된 알림 복원 (fetchedRef가 막으므로 직접 호출)
  useEffect(() => {
    if (!socket) return;
    const onReconnect = () => { void fetchNotifications(); };
    socket.on('connect', onReconnect);
    return () => { socket.off('connect', onReconnect); };
  }, [socket, fetchNotifications]);

  useEffect(() => {
    if (!socket) return;

    function handleThreadReply(payload: ThreadReplyNotificationPayload) {
      if (payload.replyAuthor.id === currentUserId) return;
      if (isChannelMuted(payload.channelId)) return;

      const newNotif: ThreadReplyNotification = {
        ...payload,
        isRead: false,
      };

      setNotifications((prev) => [newNotif, ...prev]);

      toast(`${payload.replyAuthor.name}님이 회신: ${payload.replyPreview}`, 'info');
    }

    socket.on('chat:thread:reply', handleThreadReply);
    return () => {
      socket.off('chat:thread:reply', handleThreadReply);
    };
  }, [socket, currentUserId, toast]);

  const markRead = useCallback(async (notificationId: string) => {
    await fetch(`/api/v1/notifications/${notificationId}/read`, { method: 'PATCH' });
    setNotifications((prev) =>
      prev.map((n) => n.notificationId === notificationId ? { ...n, isRead: true } : n),
    );
  }, []);

  const navigateToReply = useCallback(async (n: ThreadReplyNotification) => {
    const path = n.classId
      ? `/c/${n.classId}/chat/${n.channelId}?thread=${n.parentMessageId}`
      : `/dm/${n.channelId}?thread=${n.parentMessageId}`;
    router.push(path);
    await markRead(n.notificationId);
  }, [router, markRead]);

  const markChannelRead = useCallback(async (channelId: string) => {
    await fetch('/api/v1/notifications/read-all', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ channelId, type: 'THREAD_REPLY' }),
    });
    setNotifications((prev) =>
      prev.map((n) => n.channelId === channelId ? { ...n, isRead: true } : n),
    );
  }, []);

  const markAllRead = useCallback(async () => {
    await fetch('/api/v1/notifications/read-all', { method: 'PATCH' });
    setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
  }, []);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const unreadByChannel = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of notifications) {
      if (!n.isRead) {
        map.set(n.channelId, (map.get(n.channelId) ?? 0) + 1);
      }
    }
    return map;
  }, [notifications]);

  return {
    notifications,
    unreadCount,
    unreadByChannel,
    loaded,
    navigateToReply,
    markRead,
    markChannelRead,
    markAllRead,
    refresh: fetchNotifications,
  };
}
