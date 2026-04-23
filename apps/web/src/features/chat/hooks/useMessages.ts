'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MessageDto } from '@campfire/shared';
import type { MessagePayload, MessageEditPayload, MessageDeletePayload } from '@campfire/shared';
import type { Socket } from 'socket.io-client';
import { playNotificationSound } from '@/lib/notification-sound';

interface UseMessagesResult {
  messages: MessageDto[];
  isLoading: boolean;
  hasMore: boolean;
  loadMore: () => void;
  sendMessage: (content: string, attachments?: { fileName: string; fileSize: number; mimeType: string; url: string }[]) => Promise<void>;
  editMessage: (messageId: string, content: string) => void;
  deleteMessage: (messageId: string) => void;
}

// 메모리 내 최대 메시지 수 (이 이상이면 오래된 메시지부터 제거)
const MAX_MESSAGES = 500;

function trimMessages(msgs: MessageDto[]): MessageDto[] {
  return msgs.length > MAX_MESSAGES ? msgs.slice(0, MAX_MESSAGES) : msgs;
}

export function useMessages(channelId: string | null, socket: Socket | null, currentUser?: { id: string; name: string }): UseMessagesResult {
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const cursorRef = useRef<string | null>(null);
  const lastLoadedChannelRef = useRef<string | null>(null);
  const socketRef = useRef(socket);
  socketRef.current = socket;
  const currentUserRef = useRef(currentUser);
  currentUserRef.current = currentUser;

  // 채널 변경 시에만 히스토리 로드
  useEffect(() => {
    if (channelId === lastLoadedChannelRef.current) return;
    lastLoadedChannelRef.current = channelId;

    cursorRef.current = null;
    setMessages([]);
    setHasMore(false);

    if (!channelId) return;

    let cancelled = false;

    async function load() {
      setIsLoading(true);
      try {
        const res = await fetch(`/api/v1/channels/${channelId}/messages?limit=50`);
        if (cancelled) return;
        if (!res.ok) { setIsLoading(false); return; }
        const json = await res.json() as {
          data: MessageDto[];
          meta: { pagination: { nextCursor: string | null; hasMore: boolean } };
        };
        if (cancelled) return;
        setMessages(json.data);
        cursorRef.current = json.meta.pagination.nextCursor;
        setHasMore(json.meta.pagination.hasMore);
      } catch {
        // network error — non-critical
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    load();
    return () => { cancelled = true; };
  }, [channelId]);

  // Socket.io 룸 join/leave + reconnect re-join
  useEffect(() => {
    if (!socket || !channelId) return;

    const joinRoom = () => socket.emit('chat:channel:join', channelId);
    joinRoom();

    // reconnect 시 자동 re-join
    socket.on('connect', joinRoom);

    return () => {
      socket.off('connect', joinRoom);
      socket.emit('chat:channel:leave', channelId);
    };
  }, [socket, channelId]);

  // Socket.io 실시간 메시지 수신 (다른 사용자의 메시지)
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
        if (prev.some((m) => m.id === msg.id)) return prev;
        return trimMessages([msg, ...prev]);
      });

      // 탭이 비활성일 때 알림음
      if (document.hidden) {
        playNotificationSound();
      }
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

    function handleReactionUpdated(payload: { messageId: string }) {
      // ReactionBar 컴포넌트에 전파
      window.dispatchEvent(new CustomEvent('reaction-updated', { detail: payload }));
    }

    socket.on('chat:message:received', handleReceived);
    socket.on('chat:message:edited', handleEdited);
    socket.on('chat:message:deleted', handleDeleted);
    socket.on('chat:reaction:updated', handleReactionUpdated);
    return () => {
      socket.off('chat:message:received', handleReceived);
      socket.off('chat:message:edited', handleEdited);
      socket.off('chat:message:deleted', handleDeleted);
      socket.off('chat:reaction:updated', handleReactionUpdated);
    };
  }, [socket]);

  // 스레드 답글 추가 시 부모 메시지의 replyCount 갱신
  useEffect(() => {
    function handleThreadReply(e: Event) {
      const detail = (e as CustomEvent).detail as { parentMessageId: string };
      setMessages((prev) =>
        prev.map((m) =>
          m.id === detail.parentMessageId
            ? { ...m, replyCount: (m.replyCount ?? 0) + 1 }
            : m,
        ),
      );
    }
    window.addEventListener('thread-reply-added', handleThreadReply);
    return () => window.removeEventListener('thread-reply-added', handleThreadReply);
  }, []);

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
        setMessages((prev) => trimMessages([...prev, ...data.data]));
        cursorRef.current = data.meta.pagination.nextCursor;
        setHasMore(data.meta.pagination.hasMore);
        setIsLoading(false);
      })
      .catch(() => setIsLoading(false));
  }, [isLoading, hasMore]);

  const sendMessage = useCallback(async (content: string, attachments?: { fileName: string; fileSize: number; mimeType: string; url: string }[]) => {
    const ch = lastLoadedChannelRef.current;
    if (!ch) return;

    const tempId = `temp-${Date.now()}`;
    const optimistic: MessageDto = {
      id: tempId,
      channelId: ch,
      userId: currentUserRef.current?.id ?? '',
      userName: currentUserRef.current?.name ?? '나',
      content,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    setMessages((prev) => [optimistic, ...prev]);

    const s = socketRef.current;
    // 첨부파일이 있으면 REST로 보냄 (소켓은 텍스트만)
    if (s?.connected && !attachments?.length) {
      s.emit(
        'chat:message:send',
        { channelId: ch, content },
        (result: { ok: boolean; messageId?: string; error?: string }) => {
          if (result.ok && result.messageId) {
            // ack 성공: 낙관적 메시지를 확정된 메시지로 교체
            // (서버가 sender에게는 broadcast하지 않으므로 ack에서 직접 확정)
            const confirmedId = result.messageId;
            const user = currentUserRef.current;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === tempId
                  ? { ...m, id: confirmedId, userId: user?.id ?? m.userId, userName: user?.name ?? m.userName }
                  : m,
              ),
            );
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
      body: JSON.stringify({ content, ...(attachments ? { attachments } : {}) }),
    });

    if (res.ok) {
      const json = await res.json() as { data: MessageDto };
      setMessages((prev) => prev.map((m) => (m.id === tempId ? json.data : m)));
    } else {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
    }
  }, []);

  const editMessage = useCallback((messageId: string, content: string) => {
    // 원본 보존 (실패 시 롤백용)
    let originalContent = content;
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id === messageId) {
          originalContent = m.content;
          return { ...m, content, updatedAt: new Date().toISOString() };
        }
        return m;
      }),
    );

    const s = socketRef.current;
    if (s?.connected) {
      s.emit('chat:message:edit', { messageId, content }, (result: { ok: boolean }) => {
        if (!result.ok) {
          // 실패 시 원본 복원 — 전체 재조회 대신 해당 메시지만 되돌림
          setMessages((prev) =>
            prev.map((m) => m.id === messageId ? { ...m, content: originalContent } : m),
          );
        }
      });
    }
  }, []);

  const deleteMessage = useCallback((messageId: string) => {
    // 삭제 전 메시지 백업 (실패 시 복원용)
    let deleted: MessageDto | undefined;
    setMessages((prev) => {
      deleted = prev.find((m) => m.id === messageId);
      return prev.filter((m) => m.id !== messageId);
    });

    const s = socketRef.current;
    if (s?.connected) {
      s.emit('chat:message:delete', { messageId }, (result: { ok: boolean }) => {
        if (!result.ok && deleted) {
          // 실패 시 메시지 복원
          setMessages((prev) => {
            if (prev.some((m) => m.id === messageId)) return prev;
            return [deleted!, ...prev].sort((a, b) =>
              new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
            );
          });
        }
      });
    }
  }, []);

  return { messages, isLoading, hasMore, loadMore, sendMessage, editMessage, deleteMessage };
}
