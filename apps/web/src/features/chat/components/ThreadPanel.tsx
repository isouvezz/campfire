'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { X, Send } from 'lucide-react';
import { MarkdownContent } from './MarkdownContent';
import type { MessageDto } from '@campfire/shared';

interface ThreadPanelProps {
  parentMessage: MessageDto;
  onClose: () => void;
}

export function ThreadPanel({ parentMessage, onClose }: ThreadPanelProps) {
  const [replies, setReplies] = useState<MessageDto[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  // 스레드 로드
  const cancelledRef = useRef(false);

  const fetchReplies = useCallback(async () => {
    try {
      setIsLoading(true);
      const res = await fetch(`/api/v1/messages/${parentMessage.id}/thread?limit=100`);
      if (cancelledRef.current) return;
      if (res.ok) {
        const json = await res.json() as { data: MessageDto[] };
        if (!cancelledRef.current) setReplies(json.data);
      }
    } catch {
      // network error — non-critical for polling
    } finally {
      if (!cancelledRef.current) setIsLoading(false);
    }
  }, [parentMessage.id]);

  useEffect(() => {
    cancelledRef.current = false;
    fetchReplies();
    const interval = setInterval(fetchReplies, 3000);
    return () => {
      cancelledRef.current = true;
      clearInterval(interval);
    };
  }, [fetchReplies]);

  // 다른 사용자의 스레드 답글 소켓 수신 → 즉시 갱신
  useEffect(() => {
    function handleThreadReplied(e: Event) {
      const detail = (e as CustomEvent).detail as { parentMessageId: string };
      if (detail.parentMessageId === parentMessage.id) {
        fetchReplies();
      }
    }
    // useMessages에서 소켓 → window event로 전파함
    window.addEventListener('thread-replied', handleThreadReplied);
    return () => window.removeEventListener('thread-replied', handleThreadReplied);
  }, [parentMessage.id, fetchReplies]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [replies.length]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    const content = input.trim();
    if (!content || isSending) return;

    setIsSending(true);
    setInput('');

    const res = await fetch(`/api/v1/messages/${parentMessage.id}/thread`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });

    if (res.ok) {
      const json = await res.json() as { data: MessageDto };
      setReplies((prev) => [...prev, json.data]);

      // 부모 메시지의 replyCount 갱신을 알림 (로컬)
      window.dispatchEvent(new CustomEvent('thread-reply-added', {
        detail: { parentMessageId: parentMessage.id },
      }));

      // 소켓으로 다른 사용자에게 알림
      window.dispatchEvent(new CustomEvent('thread-reply-request', {
        detail: { channelId: parentMessage.channelId, parentMessageId: parentMessage.id },
      }));
    }

    setIsSending(false);
  }

  return (
    <div className="flex h-full w-full flex-col border-l border-zinc-800 bg-zinc-900 md:w-[400px]">
      {/* 헤더 */}
      <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2">
        <span className="text-sm font-medium text-white">스레드</span>
        <button onClick={onClose} className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white">
          <X size={16} />
        </button>
      </div>

      {/* 부모 메시지 */}
      <div className="border-b border-zinc-800 px-4 py-3">
        <div className="flex items-baseline gap-2">
          <span className="text-sm font-medium text-orange-400">{parentMessage.userName}</span>
          <span className="text-[10px] text-zinc-600">
            {new Date(parentMessage.createdAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}
          </span>
        </div>
        <MarkdownContent content={parentMessage.content} />
      </div>

      {/* 답글 목록 */}
      <div className="flex-1 overflow-y-auto px-4 py-2">
        {isLoading && replies.length === 0 && (
          <div className="py-4 text-center text-sm text-zinc-500">로딩 중...</div>
        )}
        {!isLoading && replies.length === 0 && (
          <div className="py-4 text-center text-sm text-zinc-500">아직 답글이 없습니다</div>
        )}
        {replies.map((reply) => (
          <div key={reply.id} className="py-1.5">
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-medium text-orange-400">{reply.userName}</span>
              <span className="text-[10px] text-zinc-600">
                {new Date(reply.createdAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
            <MarkdownContent content={reply.content} />
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      {/* 답글 입력 */}
      <form onSubmit={handleSend} className="border-t border-zinc-800 p-3">
        <div className="flex items-center gap-2 rounded-lg bg-zinc-800 px-3 py-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="답글 작성..."
            disabled={isSending}
            className="flex-1 bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!input.trim() || isSending}
            className="rounded p-1 text-zinc-500 hover:text-orange-400 disabled:opacity-30"
          >
            <Send size={16} />
          </button>
        </div>
      </form>
    </div>
  );
}
