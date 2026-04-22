'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { MessageDto } from '@campfire/shared';

interface UseMessagesResult {
  messages: MessageDto[];
  isLoading: boolean;
  hasMore: boolean;
  loadMore: () => void;
  sendMessage: (content: string) => Promise<void>;
}

export function useMessages(channelId: string | null): UseMessagesResult {
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const cursorRef = useRef<string | null>(null);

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

  useEffect(() => {
    cursorRef.current = null;
    setMessages([]);
    fetchMessages();
  }, [fetchMessages]);

  const loadMore = useCallback(() => {
    if (!isLoading && hasMore && cursorRef.current) {
      fetchMessages(cursorRef.current);
    }
  }, [isLoading, hasMore, fetchMessages]);

  const sendMessage = useCallback(async (content: string) => {
    if (!channelId) return;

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
  }, [channelId]);

  return { messages, isLoading, hasMore, loadMore, sendMessage };
}
