'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDataChannel, useLocalParticipant } from '@livekit/components-react';
import { Smile } from 'lucide-react';
import {
  decodeReactionPayload,
  encodeReactionPayload,
  getReactionSenderName,
  isAllowedReactionEmoji,
  nextReactionId,
  REACTION_DISPLAY_MS,
  REACTION_EMOJIS,
  REACTION_EVENT,
  REACTION_LOCAL_SENDER_FALLBACK,
  REACTION_TOPIC,
} from './_lib';

interface FloatingReaction {
  id: string;
  emoji: string;
  senderName: string;
}

export function ReactionLayer() {
  const [items, setItems] = useState<FloatingReaction[]>([]);
  const counterRef = useRef(0);

  const addReaction = useCallback((emoji: string, senderName: string) => {
    if (!isAllowedReactionEmoji(emoji)) return;
    counterRef.current += 1;
    const id = nextReactionId(counterRef.current);
    setItems((prev) => [...prev, { id, emoji, senderName }]);
    window.setTimeout(() => {
      setItems((prev) => prev.filter((r) => r.id !== id));
    }, REACTION_DISPLAY_MS);
  }, []);

  const onMessage = useCallback((msg: { payload: Uint8Array; from?: { identity: string; name?: string } }) => {
    const emoji = decodeReactionPayload(msg.payload);
    if (!emoji) return;
    addReaction(emoji, getReactionSenderName(msg.from));
  }, [addReaction]);

  useDataChannel(REACTION_TOPIC, onMessage);

  // 본인이 보낸 리액션은 LiveKit이 자기 자신에게 echo하지 않으므로 CustomEvent로 직접 수신
  useEffect(() => {
    const h = (e: Event) => {
      const detail = (e as CustomEvent<{ emoji: string; senderName: string }>).detail;
      if (detail) addReaction(detail.emoji, detail.senderName);
    };
    window.addEventListener(REACTION_EVENT, h);
    return () => window.removeEventListener(REACTION_EVENT, h);
  }, [addReaction]);

  // body portal에 토스트 스타일 — 화면 우상단(컨트롤바·강사 패널과 충돌 적음)에 누적
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="pointer-events-none fixed bottom-24 left-1/2 z-[200] flex -translate-x-1/2 flex-col-reverse items-center gap-2">
      {items.map((r) => (
        <div
          key={r.id}
          className="reaction-toast flex items-center gap-2 rounded-full border border-white/10 bg-black/75 px-3 py-1.5 shadow-lg backdrop-blur-sm"
        >
          <span className="text-2xl leading-none">{r.emoji}</span>
          <span className="text-xs font-medium text-white">{r.senderName}</span>
        </div>
      ))}
    </div>,
    document.body,
  );
}

export function ReactionPicker() {
  const [open, setOpen] = useState(false);
  const { send } = useDataChannel(REACTION_TOPIC);
  const { localParticipant } = useLocalParticipant();

  async function pick(emoji: (typeof REACTION_EMOJIS)[number]) {
    setOpen(false);
    if (!send) return;
    const payload = encodeReactionPayload(emoji);
    try {
      await send(payload, { reliable: false });
    } catch (err) {
      console.error('[reaction] send failed', err);
    }
    // 본인은 자기가 보낸 메시지를 받지 않으므로 직접 dispatch해 ReactionLayer가 띄우도록
    const senderName = getReactionSenderName(localParticipant, REACTION_LOCAL_SENDER_FALLBACK);
    window.dispatchEvent(new CustomEvent(REACTION_EVENT, { detail: { emoji, senderName } }));
  }

  // ESC로 닫기
  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [open]);

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-label="리액션"
        aria-expanded={open}
        className="flex items-center gap-1.5 rounded-full bg-zinc-700/50 px-3.5 py-2 text-[13px] font-medium text-zinc-400 transition-colors hover:bg-zinc-600 hover:text-white"
      >
        <Smile size={15} />
        <span className="hidden sm:inline">리액션</span>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute bottom-full left-1/2 z-50 mb-2 flex -translate-x-1/2 gap-1 rounded-full border border-zinc-700 bg-zinc-800 px-2 py-1.5 shadow-xl">
            {REACTION_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                onClick={() => void pick(emoji)}
                className="rounded-full px-2 py-1 text-2xl transition-transform hover:scale-125"
                aria-label={`${emoji} 리액션`}
              >
                {emoji}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
