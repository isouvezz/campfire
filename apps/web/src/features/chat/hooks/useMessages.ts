'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MessageDto } from '@campfire/shared';
import type { MessagePayload } from '@campfire/shared';
import type { Socket } from 'socket.io-client';

interface UseMessagesResult {
  messages: MessageDto[];
  isLoading: boolean;
  hasMore: boolean;
  loadMore: () => void;
  sendMessage: (content: string) => Promise<void>;
}

export function useMessages(channelId: string | null, socket: Socket | null): UseMessagesResult {
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const cursorRef = useRef<string | null>(null);
  const prevChannelRef = useRef<string | null>(null);

  // REST로 히스토리 로드
  const fetchMessages = useCallback(async (cursor?: string) => {
    if (!channelId) return;
    setIsLoading(true);

    const params = new URLSearchParams({ limit: '50' });
    if (cursor) params.set('cursor', cursor);

    const res = await fetch(`/api/v1/channels/${channelId}/messages?${params}`);
    if (!res.ok) {
      setIsLoading(false);
      return;
    }

    const json = await res.json() as {
      data: MessageDto[];
      meta: { pagination: { nextCursor: string | null; hasMore: boolean } };
    };

    setMessages((prev) => cursor ? [...prev, ...json.data] : json.data);
    cursorRef.current = json.meta.pagination.nextCursor;
    setHasMore(json.meta.pagination.hasMore);
    setIsLoading(false);
  }, [channelId]);

  // 채널 변경 시 히스토리 로드 + Socket.io 룸 join/leave
  useEffect(() => {
    if (prevChannelRef.current && socket) {
      socket.emit('chat:channel:leave', prevChannelRef.current);
    }

    cursorRef.current = null;
    setMessages([]);

    if (channelId) {
      fetchMessages();
      if (socket) {
        socket.emit('chat:channel:join', channelId);
      }
    }

    prevChannelRef.current = channelId;
  }, [channelId, socket, fetchMessages]);

  // Socket.io 실시간 메시지 수신
  useEffect(() => {
    if (!socket) return;

    function handleReceived(payload: MessagePayload) {
      if (payload.channelId !== channelId) return;

      const msg: MessageDto = {
        id: payload.id,
        channelId: payload.channelId,
        userId: payload.userId,
        userName: payload.userName,
        content: payload.content,
        createdAt: payload.createdAt,
        updatedAt: payload.createdAt,
      };

      setMessages((prev) => {
        // 중복 방지 (낙관적 업데이트 or 이미 수신)
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [msg, ...prev];
      });
    }

    socket.on('chat:message:received', handleReceived);
    return () => {
      socket.off('chat:message:received', handleReceived);
    };
  }, [socket, channelId]);

  const loadMore = useCallback(() => {
    if (!isLoading && hasMore && cursorRef.current) {
      fetchMessages(cursorRef.current);
    }
  }, [isLoading, hasMore, fetchMessages]);

  const sendMessage = useCallback(async (content: string) => {
    if (!channelId) return;

    // Socket.io로 전송 (연결되어 있으면)
    if (socket?.connected) {
      const tempId = `temp-${Date.now()}`;
      const optimistic: MessageDto = {
        id: tempId,
        channelId,
        userId: '',
        userName: '',
        content,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      setMessages((prev) => [optimistic, ...prev]);

      socket.emit(
        'chat:message:send',
        { channelId, content },
        (result: { ok: boolean; messageId?: string; error?: string }) => {
          if (!result.ok) {
            // 실패 시 롤백
            setMessages((prev) => prev.filter((m) => m.id !== tempId));
          }
          // 성공 시 chat:message:received 이벤트가 올 때 실제 메시지로 교체됨
          // 낙관적 메시지 제거 (received에서 실제 메시지가 추가됨)
          if (result.ok) {
            setMessages((prev) => prev.filter((m) => m.id !== tempId));
          }
        },
      );
      return;
    }

    // REST 폴백
    const tempId = `temp-${Date.now()}`;
    const optimistic: MessageDto = {
      id: tempId,
      channelId,
      userId: '',
      userName: '',
      content,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setMessages((prev) => [optimistic, ...prev]);

    const res = await fetch(`/api/v1/channels/${channelId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });

    if (res.ok) {
      const json = await res.json() as { data: MessageDto };
      setMessages((prev) => prev.map((m) => (m.id === tempId ? json.data : m)));
    } else {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
    }
  }, [channelId, socket]);

  return { messages, isLoading, hasMore, loadMore, sendMessage };
}
