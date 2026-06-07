'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactionGroup } from '@campfire/shared';
import { useCustomEmojiCtx } from './CustomEmojiContext';
import { hapticLight } from '@/lib/mobile-bridge';
import { Tooltip } from '@/components/ui/Tooltip';
import { formatReactionTooltip } from '../lib/format-reactors';

interface ReactionBarProps {
  messageId: string;
  initialReactions?: ReactionGroup[];
  currentUserName?: string;
}

const CUSTOM_EMOJI_RE = /^:([a-z0-9][a-z0-9_-]{1,30}):$/;

export function ReactionBar({ messageId, initialReactions, currentUserName }: ReactionBarProps) {
  const { map: customEmojiMap } = useCustomEmojiCtx();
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

  const applyOptimisticToggle = useCallback((emoji: string) => {
    setReactions((prev) => {
      const existing = prev.find((r) => r.emoji === emoji);
      const userName = currentUserName ?? '';
      if (existing) {
        return prev
          .map((r) => r.emoji !== emoji ? r : (r.reacted
            ? { ...r, count: r.count - 1, reacted: false, users: r.users.filter((u) => u !== userName) }
            : { ...r, count: r.count + 1, reacted: true, users: userName ? [...r.users, userName] : r.users }))
          .filter((r) => r.count > 0);
      }
      return [...prev, { emoji, count: 1, users: userName ? [userName] : [], reacted: true }];
    });
  }, [currentUserName]);

  // 호버 이모지피커(EmojiPickerButton)에서 직접 발송한 reaction-toggle-request도 낙관적으로 반영
  // (EmojiPickerButton은 toggleReaction을 거치지 않고 이벤트만 발송함)
  // fromBar: true 마커가 있으면 이미 applyOptimisticToggle을 직접 호출했으므로 스킵
  useEffect(() => {
    function handleToggleRequest(e: Event) {
      const detail = (e as CustomEvent).detail as { messageId: string; emoji: string; fromBar?: boolean };
      if (detail.messageId !== messageId || detail.fromBar) return;
      applyOptimisticToggle(detail.emoji);
    }
    window.addEventListener('reaction-toggle-request', handleToggleRequest);
    return () => window.removeEventListener('reaction-toggle-request', handleToggleRequest);
  }, [messageId, applyOptimisticToggle]);

  function toggleReaction(emoji: string) {
    hapticLight();
    applyOptimisticToggle(emoji);

    // fromBar: true — ReactionBar가 이미 낙관적 업데이트를 직접 적용했으므로 리스너가 중복 적용 안 하도록
    window.dispatchEvent(new CustomEvent('reaction-toggle-request', {
      detail: { messageId, emoji, fromBar: true },
    }));
  }

  if (reactions.length === 0) return <></>;

  return (
    <div className="mt-0.5 flex flex-wrap gap-1">
      {reactions.map((r) => (
        // 슬랙식 — 칩 hover 시 누가 반응했는지(본인은 "나", 다수면 "외 N명") 표시.
        // 반응 칩은 스크롤 컨테이너 하단에 있어 placement="top"으로 잘림 방지(슬랙과 동일하게 위로).
        <Tooltip key={r.emoji} text={formatReactionTooltip(r.users, r.emoji, currentUserName)} placement="top">
          <button
            onClick={() => toggleReaction(r.emoji)}
            aria-pressed={r.reacted}
            aria-label={`${r.emoji} ${r.count}명, ${r.reacted ? '반응 취소' : '반응 추가'}`}
            className={`flex items-center gap-1 rounded-lg border px-1.5 py-1.5 transition-colors md:py-1 ${
              r.reacted
                ? 'border-orange-500/60 bg-orange-500/15 hover:bg-orange-500/20'
                : 'border-control bg-hover/60 hover:border-control-strong hover:bg-control/60'
            }`}
          >
            {(() => {
              const m = CUSTOM_EMOJI_RE.exec(r.emoji);
              const name = m?.[1];
              const entry = name ? customEmojiMap.get(name) : undefined;
              return entry
                ? <img src={entry.url} alt={r.emoji} title={r.emoji} className="inline-block h-[1.25rem] w-[1.25rem] align-text-bottom" draggable={false} />
                : <span className="text-[1.05rem] leading-none">{r.emoji}</span>;
            })()}
            <span className={`text-xs font-semibold tabular-nums ${r.reacted ? 'text-orange-600 dark:text-orange-300' : 'text-muted-foreground'}`}>{r.count}</span>
          </button>
        </Tooltip>
      ))}
    </div>
  );
}
