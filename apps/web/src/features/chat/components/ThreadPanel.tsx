'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { X, Send, Pencil, Trash2 } from 'lucide-react';
import { MarkdownContent } from './MarkdownContent';
import type { MessageDto } from '@campfire/shared';

interface ThreadPanelProps {
  parentMessage: MessageDto;
  currentUserId?: string;
  onClose: () => void;
}

export function ThreadPanel({ parentMessage, currentUserId, onClose }: ThreadPanelProps) {
  const [replies, setReplies] = useState<MessageDto[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);
  const editRef = useRef<HTMLInputElement>(null);

  const cancelledRef = useRef(false);
  const fetchingRef = useRef(false);

  const fetchReplies = useCallback(async () => {
    if (fetchingRef.current) return; // 중복 fetch 방지
    fetchingRef.current = true;
    try {
      setIsLoading(true);
      const res = await fetch(`/api/v1/messages/${parentMessage.id}/thread?limit=100`);
      if (cancelledRef.current) return;
      if (res.ok) {
        const json = await res.json() as { data: MessageDto[] };
        if (!cancelledRef.current) setReplies(json.data);
      }
    } catch {
      // network error
    } finally {
      fetchingRef.current = false;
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

  useEffect(() => {
    function handleThreadReplied(e: Event) {
      const detail = (e as CustomEvent).detail as { parentMessageId: string };
      if (detail.parentMessageId === parentMessage.id) fetchReplies();
    }
    window.addEventListener('thread-replied', handleThreadReplied);
    return () => window.removeEventListener('thread-replied', handleThreadReplied);
  }, [parentMessage.id, fetchReplies]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [replies.length]);

  useEffect(() => {
    if (editingId) requestAnimationFrame(() => editRef.current?.focus());
  }, [editingId]);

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
      window.dispatchEvent(new CustomEvent('thread-reply-added', { detail: { parentMessageId: parentMessage.id } }));
      window.dispatchEvent(new CustomEvent('thread-reply-request', { detail: { channelId: parentMessage.channelId, parentMessageId: parentMessage.id } }));
    }
    setIsSending(false);
  }

  async function handleEdit(replyId: string) {
    const content = editContent.trim();
    if (!content) return;

    const res = await fetch(`/api/v1/messages/${replyId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content }),
    });

    if (res.ok) {
      setReplies((prev) => prev.map((r) => r.id === replyId ? { ...r, content, updatedAt: new Date().toISOString() } : r));
    }
    setEditingId(null);
  }

  async function handleDelete(replyId: string) {
    const res = await fetch(`/api/v1/messages/${replyId}`, { method: 'DELETE' });
    if (res.ok) {
      setReplies((prev) => prev.filter((r) => r.id !== replyId));
    }
  }

  function formatRelative(iso: string): string {
    const diff = Date.now() - new Date(iso).getTime();
    const min = Math.floor(diff / 60000);
    if (min < 1) return '방금';
    if (min < 60) return `${min}분 전`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}시간 전`;
    return new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  }

  return (
    <div className="flex h-full w-full flex-col border-l border-[#202225] bg-[#2c2e35] md:w-[400px]">
      {/* 헤더 */}
      <div className="flex items-center justify-between border-b border-[#202225] px-4 py-2">
        <span className="text-sm font-medium text-white">스레드</span>
        <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white" aria-label="스레드 닫기">
          <X size={16} />
        </button>
      </div>

      {/* 부모 메시지 */}
      <div className="border-b border-[#202225] px-4 py-3">
        <div className="flex items-baseline gap-2">
          <span className="text-sm font-medium text-orange-400">{parentMessage.userName}</span>
          <span className="text-[10px] text-zinc-600">{formatRelative(parentMessage.createdAt)}</span>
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
        {replies.map((reply) => {
          const isOwn = reply.userId === currentUserId;
          const isEdited = reply.createdAt !== reply.updatedAt;

          return (
            <div key={reply.id} className="group/reply py-1.5">
              <div className="flex items-baseline gap-2">
                <span className="text-sm font-medium text-orange-400">{reply.userName}</span>
                <span className="text-[10px] text-zinc-600">{formatRelative(reply.createdAt)}</span>
                {isEdited && <span className="text-[10px] text-zinc-600">(수정됨)</span>}

                {/* 수정/삭제 버튼 — 본인 답글만 */}
                {isOwn && editingId !== reply.id && (
                  <span className="ml-auto hidden items-center gap-1 group-hover/reply:flex">
                    <button
                      onClick={() => { setEditingId(reply.id); setEditContent(reply.content); }}
                      className="rounded p-0.5 text-zinc-600 hover:text-zinc-300"
                      title="수정"
                    >
                      <Pencil size={12} />
                    </button>
                    <button
                      onClick={() => handleDelete(reply.id)}
                      className="rounded p-0.5 text-zinc-600 hover:text-red-400"
                      title="삭제"
                    >
                      <Trash2 size={12} />
                    </button>
                  </span>
                )}
              </div>

              {editingId === reply.id ? (
                <div className="mt-1">
                  <input
                    ref={editRef}
                    type="text"
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleEdit(reply.id);
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    className="w-full rounded bg-zinc-800 px-2 py-1 text-sm text-white focus:outline-none focus:ring-1 focus:ring-orange-500"
                  />
                  <div className="mt-1 text-[10px] text-zinc-600">Enter 저장 · Esc 취소</div>
                </div>
              ) : (
                <MarkdownContent content={reply.content} />
              )}
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* 답글 입력 */}
      <form onSubmit={handleSend} className="border-t border-[#202225] p-3">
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
