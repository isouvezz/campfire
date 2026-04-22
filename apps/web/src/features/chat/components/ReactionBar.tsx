'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ReactionGroup } from '@campfire/shared';

interface ReactionBarProps {
  messageId: string;
}

// 소켓에서 reaction:updated 이벤트를 수신할 때 이 함수를 호출
// (ChatPanel 또는 useMessages에서 window event로 전파)
export function emitReactionUpdate(messageId: string) {
  window.dispatchEvent(new CustomEvent('reaction-updated', { detail: { messageId } }));
}

export function ReactionBar({ messageId }: ReactionBarProps) {
  const [reactions, setReactions] = useState<ReactionGroup[]>([]);

  const fetchReactions = useCallback(async () => {
    const res = await fetch(`/api/v1/messages/${messageId}/reactions`);
    if (res.ok) {
      const json = await res.json() as { data: ReactionGroup[] };
      setReactions(json.data);
    }
  }, [messageId]);

  useEffect(() => {
    fetchReactions();
  }, [fetchReactions]);

  // 소켓 이벤트 수신 (window custom event)
  useEffect(() => {
    function handleUpdate(e: Event) {
      const detail = (e as CustomEvent).detail as { messageId: string };
      if (detail.messageId === messageId) {
        fetchReactions();
      }
    }
    window.addEventListener('reaction-updated', handleUpdate);
    return () => window.removeEventListener('reaction-updated', handleUpdate);
  }, [messageId, fetchReactions]);

  async function toggleReaction(emoji: string) {
    // 낙관적 업데이트
    setReactions((prev) =>
      prev.map((r) => {
        if (r.emoji !== emoji) return r;
        return r.reacted
          ? { ...r, count: r.count - 1, reacted: false }
          : { ...r, count: r.count + 1, reacted: true };
      }).filter((r) => r.count > 0),
    );

    await fetch(`/api/v1/messages/${messageId}/reactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emoji }),
    });

    // 서버 반영 대기 후 동기화 (낙관적 업데이트 flicker 방지)
    setTimeout(fetchReactions, 300);
  }

  if (reactions.length === 0) return null;

  return (
    <div className="mt-0.5 flex flex-wrap gap-1">
      {reactions.map((r) => (
        <button
          key={r.emoji}
          onClick={() => toggleReaction(r.emoji)}
          title={r.users.join(', ')}
          className={`flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs transition-colors ${
            r.reacted
              ? 'border-orange-500/50 bg-orange-500/10 text-orange-300'
              : 'border-zinc-700 bg-zinc-800/50 text-zinc-400 hover:border-zinc-600'
          }`}
        >
          <span>{r.emoji}</span>
          <span>{r.count}</span>
        </button>
      ))}
    </div>
  );
}
