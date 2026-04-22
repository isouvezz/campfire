'use client';

import { useState } from 'react';
import { Send } from 'lucide-react';

interface ChatInputProps {
  onSend: (content: string) => Promise<void>;
  onTyping?: () => void;
  disabled?: boolean;
}

export function ChatInput({ onSend, onTyping, disabled }: ChatInputProps) {
  const [value, setValue] = useState('');
  const [isSending, setIsSending] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const content = value.trim();
    if (!content || isSending) return;

    setIsSending(true);
    setValue('');
    await onSend(content);
    setIsSending(false);
  }

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    setValue(e.target.value);
    onTyping?.();
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    // Shift+Enter는 향후 textarea 전환 시 줄바꿈용
    if (e.key === 'Enter' && !e.shiftKey) {
      // 기본 form submit으로 처리
    }
  }

  return (
    <form onSubmit={handleSubmit} className="border-t border-zinc-800 p-4">
      <div className="flex items-center gap-2 rounded-lg bg-zinc-800 px-3 py-2">
        <input
          type="text"
          value={value}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          placeholder={disabled ? '채널을 선택하세요' : '메시지를 입력하세요...'}
          disabled={disabled || isSending}
          className="flex-1 bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none disabled:cursor-not-allowed"
        />
        <button
          type="submit"
          disabled={!value.trim() || disabled || isSending}
          className="rounded p-1 text-zinc-500 hover:text-orange-400 disabled:cursor-not-allowed disabled:opacity-30"
        >
          <Send size={18} />
        </button>
      </div>
    </form>
  );
}
