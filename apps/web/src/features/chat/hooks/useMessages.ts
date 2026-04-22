'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MessageDto } from '@campfire/shared';
import type { MessagePayload, MessageEditPayload, MessageDeletePayload } from '@campfire/shared';
import type { Socket } from 'socket.io-client';

interface UseMessagesResult {
  messages: MessageDto[];
  isLoading: boolean;
  hasMore: boolean;
  loadMore: () => void;
  sendMessage: (content: string) => Promise<void>;
  editMessage: (messageId: string, content: string) => void;
  deleteMessage: (messageId: string) => void;
}

// temp ID → 실제 서버 ID 매핑 (ack에서 받은 ID를 broadcast와 매칭)
const pendingMessages = new Map<string, string>(); // tempId → serverId

export function useMessages(channelId: string | null, socket: Socket | null): UseMessagesResult {
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const cursorRef = useRef<string | null>(null);
  const lastLoadedChannelRef = useRef<string | null>(null);
  const socketRef = useRef(socket);
  socketRef.current = socket;

  // 채널 변경 시에만 히스토리 로드
  useEffect(() => {
    if (channelId === lastLoadedChannelRef.current) return;
    lastLoadedChannelRef.current = channelId;

    cursorRef.current = null;
    setMessages([]);
    setHasMore(false);
    pendingMessages.clear();

    if (!channelId) return;

    let cancelled = false;

    async function load() {
      setIsLoading(true);
      const res = await fetch(`/api/v1/channels/${channelId}/messages?limit=50`);
      if (cancelled || !res.ok) {
        setIsLoading(false);
        return;
      }
      const json = await res.json() as {
        data: MessageDto[];
        meta: { pagination: { nextCursor: string | null; hasMore: boolean } };
      };
      if (cancelled) return;
      setMessages(json.data);
      cursorRef.current = json.meta.pagination.nextCursor;
      setHasMore(json.meta.pagination.hasMore);
      setIsLoading(false);
    }

    load();
    return () => { cancelled = true; };
  }, [channelId]);

  // Socket.io 룸 join/leave
  useEffect(() => {
    if (!socket || !channelId) return;
    socket.emit('chat:channel:join', channelId);
    return () => { socket.emit('chat:channel:leave', channelId); };
  }, [socket, channelId]);

  // Socket.io 실시간 메시지 수신
  useEffect(() => {
    if (!socket) return;

    function handleReceived(payload: MessagePayload) {
      if (lastLoadedChannelRef.current !== payload.channelId) return;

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
        // 이미 실제 ID로 존재하면 무시
        if (prev.some((m) => m.id === msg.id)) return prev;

        // ack에서 매핑된 temp ID가 있으면 교체
        let tempIdToReplace: string | null = null;
        for (const [tempId, serverId] of pendingMessages) {
          if (serverId === msg.id) {
            tempIdToReplace = tempId;
            pendingMessages.delete(tempId);
            break;
          }
        }

        if (tempIdToReplace) {
          return prev.map((m) => m.id === tempIdToReplace ? msg : m);
        }

        // 새 메시지 (다른 사용자)
        return [msg, ...prev];
      });
    }

    function handleEdited(payload: MessageEditPayload) {
      if (lastLoadedChannelRef.current !== payload.channelId) return;
      setMessages((prev) =>
        prev.map((m) =>
          m.id === payload.id ? { ...m, content: payload.content, updatedAt: payload.updatedAt } : m,
        ),
      );
    }

    function handleDeleted(payload: MessageDeletePayload) {
      if (lastLoadedChannelRef.current !== payload.channelId) return;
      setMessages((prev) => prev.filter((m) => m.id !== payload.id));
    }

    socket.on('chat:message:received', handleReceived);
    socket.on('chat:message:edited', handleEdited);
    socket.on('chat:message:deleted', handleDeleted);
    return () => {
      socket.off('chat:message:received', handleReceived);
      socket.off('chat:message:edited', handleEdited);
      socket.off('chat:message:deleted', handleDeleted);
    };
  }, [socket]);

  const loadMore = useCallback(() => {
    if (isLoading || !hasMore || !cursorRef.current || !lastLoadedChannelRef.current) return;

    const ch = lastLoadedChannelRef.current;
    const cursor = cursorRef.current;

    setIsLoading(true);
    fetch(`/api/v1/channels/${ch}/messages?limit=50&cursor=${cursor}`)
      .then((r) => r.ok ? r.json() : null)
      .then((json) => {
        if (!json) { setIsLoading(false); return; }
        const data = json as {
          data: MessageDto[];
          meta: { pagination: { nextCursor: string | null; hasMore: boolean } };
        };
        setMessages((prev) => [...prev, ...data.data]);
        cursorRef.current = data.meta.pagination.nextCursor;
        setHasMore(data.meta.pagination.hasMore);
        setIsLoading(false);
      })
      .catch(() => setIsLoading(false));
  }, [isLoading, hasMore]);

  const sendMessage = useCallback(async (content: string) => {
    const ch = lastLoadedChannelRef.current;
    if (!ch) return;

    const tempId = `temp-${Date.now()}`;
    const optimistic: MessageDto = {
      id: tempId,
      channelId: ch,
      userId: '',
      userName: '나',
      content,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setMessages((prev) => [optimistic, ...prev]);

    const s = socketRef.current;
    if (s?.connected) {
      s.emit(
        'chat:message:send',
        { channelId: ch, content },
        (result: { ok: boolean; messageId?: string; error?: string }) => {
          if (result.ok && result.messageId) {
            // ack 성공: temp ID → 서버 ID 매핑 저장
            // broadcast 이벤트에서 이 매핑을 사용해 temp 메시지를 교체
            pendingMessages.set(tempId, result.messageId);
          } else {
            // 실패: 낙관적 메시지 제거
            setMessages((prev) => prev.filter((m) => m.id !== tempId));
          }
        },
      );
      return;
    }

    // REST 폴백
    const res = await fetch(`/api/v1/channels/${ch}/messages`, {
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
  }, []);

  const editMessage = useCallback((messageId: string, content: string) => {
    // 낙관적: 즉시 UI 반영
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, content, updatedAt: new Date().toISOString() } : m,
      ),
    );

    const s = socketRef.current;
    if (s?.connected) {
      s.emit('chat:message:edit', { messageId, content }, (result: { ok: boolean }) => {
        if (!result.ok) {
          // 실패 시 원복 — 히스토리 다시 로드
          const ch = lastLoadedChannelRef.current;
          if (ch) {
            fetch(`/api/v1/channels/${ch}/messages?limit=50`)
              .then((r) => r.json())
              .then((json: { data: MessageDto[] }) => setMessages(json.data))
              .catch(() => {});
          }
        }
      });
    }
  }, []);

  const deleteMessage = useCallback((messageId: string) => {
    // 낙관적: 즉시 UI에서 제거
    setMessages((prev) => prev.filter((m) => m.id !== messageId));

    const s = socketRef.current;
    if (s?.connected) {
      s.emit('chat:message:delete', { messageId }, (result: { ok: boolean }) => {
        if (!result.ok) {
          const ch = lastLoadedChannelRef.current;
          if (ch) {
            fetch(`/api/v1/channels/${ch}/messages?limit=50`)
              .then((r) => r.json())
              .then((json: { data: MessageDto[] }) => setMessages(json.data))
              .catch(() => {});
          }
        }
      });
    }
  }, []);

  return { messages, isLoading, hasMore, loadMore, sendMessage, editMessage, deleteMessage };
}
