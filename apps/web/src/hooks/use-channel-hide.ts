'use client';

import { useState, useCallback } from 'react';

async function call(channelId: string, method: 'POST' | 'DELETE'): Promise<void> {
  const res = await fetch(`/api/v1/channels/${channelId}/hide`, { method });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(json?.error?.message ?? `Channel hide ${method} failed (status ${res.status})`);
  }
}

export async function hideChannel(channelId: string): Promise<void> {
  return call(channelId, 'POST');
}

export async function unhideChannel(channelId: string): Promise<void> {
  return call(channelId, 'DELETE');
}

/**
 * 채널 숨김/해제. 성공 시 `campfire:channels:refetch` 이벤트를 디스패치해
 * AppShell이 채널 목록을 재조회하고 isHidden/isFavorited 상태를 반영하게 한다
 * (use-channel-favorite와 동일 메커니즘 — 채널은 TanStack Query 미사용).
 */
export function useChannelHide() {
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  const run = useCallback(async (channelId: string, action: 'hide' | 'unhide') => {
    setIsPending(true);
    setError(null);
    try {
      await (action === 'hide' ? hideChannel(channelId) : unhideChannel(channelId));
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('campfire:channels:refetch'));
      }
    } catch (e) {
      setError(e instanceof Error ? e : new Error(String(e)));
    } finally {
      setIsPending(false);
    }
  }, []);

  const hide = useCallback((channelId: string) => run(channelId, 'hide'), [run]);
  const unhide = useCallback((channelId: string) => run(channelId, 'unhide'), [run]);

  return { hide, unhide, isPending, error };
}
