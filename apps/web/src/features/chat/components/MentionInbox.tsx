'use client';

import { useCallback, useEffect, useState } from 'react';
import { X, Inbox } from 'lucide-react';

interface MentionItem {
  id: string;
  channelId: string;
  channelName: string;
  classId: string;
  userId: string;
  userName: string;
  content: string;
  createdAt: string;
}

interface MentionInboxProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate?: (channelId: string, messageId: string) => void;
}

function formatRelative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return '방금';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}분 전`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}시간 전`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day}일 전`;
  return new Date(iso).toLocaleDateString('ko-KR', { month: 'short', day: 'numeric' });
}

export function MentionInbox({ isOpen, onClose, onNavigate }: MentionInboxProps) {
  const [mentions, setMentions] = useState<MentionItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const fetchMentions = useCallback(async () => {
    setIsLoading(true);
    const res = await fetch('/api/v1/mentions?limit=30');
    if (res.ok) {
      const json = await res.json() as { data: MentionItem[] };
      setMentions(json.data);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    if (isOpen) fetchMentions();
  }, [isOpen, fetchMentions]);

  if (!isOpen) return null;

  return (
    <div className="flex h-full w-full flex-col border-l border-[#202225] bg-[#2c2e35] md:w-80">
      {/* 헤더 */}
      <div className="flex items-center justify-between border-b border-[#202225] bg-[#2c2e35]/50 px-4 py-3">
        <div className="flex items-center gap-2">
          <Inbox size={16} className="text-zinc-400" />
          <h3 className="text-sm font-semibold text-white">받은 편지함</h3>
        </div>
        <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-white" aria-label="받은 편지함 닫기">
          <X size={16} />
        </button>
      </div>

      {/* 내용 */}
      <div className="flex-1 overflow-y-auto">
        {isLoading && (
          <div className="space-y-0">
            {[1, 2, 3].map((i) => (
              <div key={i} className="animate-pulse border-b border-[#202225]/50 px-4 py-3">
                <div className="flex items-center gap-2">
                  <div className="h-6 w-6 rounded-full bg-zinc-700/50" />
                  <div className="h-3 w-20 rounded bg-zinc-700/50" />
                  <div className="ml-auto h-2.5 w-10 rounded bg-zinc-800/50" />
                </div>
                <div className="mt-2 h-2.5 w-16 rounded bg-zinc-800/40" />
                <div className="mt-1.5 h-3 w-full rounded bg-zinc-700/30" />
              </div>
            ))}
          </div>
        )}

        {!isLoading && mentions.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-zinc-500">
            <Inbox size={32} className="mb-2 opacity-50" />
            <p className="text-sm">멘션된 메시지가 없습니다</p>
          </div>
        )}

        {mentions.map((m) => (
          <button
            key={m.id}
            onClick={() => {
              onNavigate?.(m.channelId, m.id);
              onClose();
            }}
            className="w-full border-b border-[#202225]/50 px-4 py-3 text-left transition-all duration-150 hover:bg-[#35373c]"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-orange-700 text-[10px] font-bold text-white">
                  {m.userName.charAt(0)}
                </div>
                <span className="text-sm font-medium text-zinc-200">{m.userName}</span>
              </div>
              <span className="text-[10px] text-zinc-600">{formatRelative(m.createdAt)}</span>
            </div>
            <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-zinc-500">
              <span>#</span>
              <span>{m.channelName}</span>
            </div>
            <p className="mt-1 line-clamp-2 text-sm text-zinc-400">{m.content}</p>
          </button>
        ))}
      </div>
    </div>
  );
}
