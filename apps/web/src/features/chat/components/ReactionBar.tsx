'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactionGroup } from '@campfire/shared';

interface ReactionBarProps {
  messageId: string;
  initialReactions?: ReactionGroup[];
}

export function ReactionBar({ messageId, initialReactions }: ReactionBarProps) {
  const [reactions, setReactions] = useState<ReactionGroup[]>(initialReactions ?? []);
  const syncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // initialReactions이 바뀌면 (메시지 재로드 시) 반영
  useEffect(() => {
    if (initialReactions) setReactions(initialReactions);
  }, [initialReactions]);

  const fetchReactions = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/messages/${messageId}/reactions`);
      if (res.ok) {
        const json = await res.json() as { data: ReactionGroup[] };
        setReactions(json.data);
      }
    } catch { /* ignore */ }
  }, [messageId]);

  // 소켓 이벤트 수신 → 서버에서 최신 데이터 가져옴
  useEffect(() => {
    function handleUpdate(e: Event) {
      const detail = (e as CustomEvent).detail as { messageId: string };
      if (detail.messageId === messageId) {
        fetchReactions();
      }
    }
    window.addEventListener('reaction-updated', handleUpdate);
    return () => {
      window.removeEventListener('reaction-updated', handleUpdate);
      if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
    };
  }, [messageId, fetchReactions]);

  function toggleReaction(emoji: string) {
    setReactions((prev) => {
      const existing = prev.find((r) => r.emoji === emoji);
      if (existing) {
        return prev
          .map((r) => r.emoji !== emoji ? r : (r.reacted
            ? { ...r, count: r.count - 1, reacted: false }
            : { ...r, count: r.count + 1, reacted: true }))
          .filter((r) => r.count > 0);
      }
      return [...prev, { emoji, count: 1, users: [], reacted: true }];
    });

    window.dispatchEvent(new CustomEvent('reaction-toggle-request', {
      detail: { messageId, emoji },
    }));
  }

  if (reactions.length === 0) return null;

  return (
    <div className="mt-0.5 flex flex-wrap gap-1">
      {reactions.map((r) => (
        <button
          key={r.emoji}
          onClick={() => toggleReaction(r.emoji)}
          title={r.users.join(', ')}
          className={`flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition-all duration-150 hover:scale-105 ${
            r.reacted
              ? 'border-orange-500/50 bg-orange-500/10 text-orange-300 hover:bg-orange-500/20'
              : 'border-zinc-700 bg-zinc-800/50 text-zinc-400 hover:border-zinc-600 hover:bg-zinc-700/50'
          }`}
        >
          <span>{r.emoji}</span>
          <span>{r.count}</span>
        </button>
      ))}
    </div>
  );
}
