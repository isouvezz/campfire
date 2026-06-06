'use client';
import { useEffect, useRef } from 'react';

interface Props {
  onSend: (text: string) => void;
  onClose: () => void;
}

export function LoungeChatInput({ onSend, onClose }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-focus on mount
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  // Click-outside closes
  useEffect(() => {
    function handleMouseDown(e: MouseEvent) {
      if (inputRef.current && !inputRef.current.closest('[data-lounge-chat-input]')?.contains(e.target as Node)) {
        onClose();
      }
    }
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [onClose]);

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    // Korean IME: Enter fired mid-composition must be ignored
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      const text = inputRef.current?.value.trim().slice(0, 100) ?? '';
      if (text.length > 0) {
        onSend(text);
      } else {
        onClose();
      }
    }
  }

  return (
    <div
      data-lounge-chat-input
      className="absolute left-1/2 bottom-3 -translate-x-1/2 z-30 flex w-[min(420px,calc(100%-32px))] items-center gap-2 rounded-full bg-[#2c2e35]/70 border border-zinc-700/70 px-4 py-2 shadow-xl backdrop-blur-sm"
    >
      <input
        ref={inputRef}
        type="text"
        maxLength={100}
        placeholder="메시지 입력 (Enter 전송, Esc 취소)"
        className="flex-1 bg-transparent text-sm text-foreground placeholder:text-zinc-500 outline-none"
        onKeyDown={handleKeyDown}
      />
    </div>
  );
}
