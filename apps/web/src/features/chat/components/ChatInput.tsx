'use client';

import { useState } from 'react';
import { Send } from 'lucide-react';

interface ChatInputProps {
  onSend: (content: string) => Promise<void>;
  disabled?: boolean;
}

export function ChatInput({ onSend, disabled }: ChatInputProps) {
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

  return (
    <form onSubmit={handleSubmit} className="border-t border-zinc-800 p-4">
      <div className="flex items-center gap-2 rounded-lg bg-zinc-800 px-3 py-2">
        <input
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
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
