'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MessagesSquare } from 'lucide-react';
import { MarkdownContent } from './MarkdownContent';
import { RightSidebarShell } from './RightSidebarShell';
import { Avatar } from '@/components/ui/Avatar';
import { formatRelativeTime } from './_lib';
import type { ThreadListItem } from '../lib/build-thread-list';

interface ThreadListPanelProps {
  channelId: string;
  isOpen: boolean;
  onClose: () => void;
  unreadParentIds: Set<string>;
  onOpenThread: (parentId: string) => void;
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  onGroupMentionClick?: (token: string, e: React.MouseEvent) => void;
  onChannelMentionClick?: (channelId: string) => void;
}

export function ThreadListPanel({ channelId, isOpen, onClose, unreadParentIds, onOpenThread, onUserMentionClick, onGroupMentionClick, onChannelMentionClick }: ThreadListPanelProps) {
  const [threads, setThreads] = useState<ThreadListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(false);

  // 채널 전환 시 옛 채널 목록이 한 프레임 보이지 않도록 렌더 중 동기 리셋(플리커 방지).
  const prevChannelRef = useRef(channelId);
  if (prevChannelRef.current !== channelId) {
    prevChannelRef.current = channelId;
    setThreads([]);
    setIsLoading(true);
    setError(false);
  }

  const fetchThreads = useCallback(async () => {
    setIsLoading(true);
    setError(false);
    try {
      const res = await fetch(`/api/v1/channels/${channelId}/threads`);
      if (res.ok) {
        const json = await res.json() as { data: { threads: ThreadListItem[] } };
        setThreads(json.data.threads);
      } else { setError(true); }
    } catch { setError(true); }
    setIsLoading(false);
  }, [channelId]);

  useEffect(() => { if (isOpen) void fetchThreads(); }, [isOpen, fetchThreads]);

  useEffect(() => {
    if (!isOpen) return;
    function onReplied(e: Event) {
      const detail = (e as CustomEvent).detail as { channelId?: string } | undefined;
      if (!detail?.channelId || detail.channelId === channelId) void fetchThreads();
    }
    window.addEventListener('thread-replied', onReplied);
    return () => window.removeEventListener('thread-replied', onReplied);
  }, [isOpen, channelId, fetchThreads]);

  if (!isOpen) return null;

  return (
    <RightSidebarShell icon={<MessagesSquare size={14} />} title="스레드" count={threads.length} onClose={onClose} closeLabel="스레드 목록 닫기">
      {isLoading && (
        <div className="space-y-0">
          {[1, 2, 3].map((i) => (
            <div key={i} className="animate-pulse border-b border-border-strong/50 px-4 py-3">
              <div className="flex items-center gap-2">
                <div className="h-6 w-6 rounded-full bg-control/50" />
                <div className="h-3 w-20 rounded bg-control/50" />
              </div>
              <div className="mt-2 h-3 w-full rounded bg-control/30" />
            </div>
          ))}
        </div>
      )}
      {!isLoading && error && (
        <div className="flex flex-col items-center justify-center py-12 text-subtle-foreground">
          <p className="text-sm">스레드를 불러오지 못했습니다</p>
          <button onClick={() => void fetchThreads()} className="mt-3 rounded-md bg-control px-3 py-1.5 text-xs text-foreground-bright hover:bg-control-strong">다시 시도</button>
        </div>
      )}
      {!isLoading && !error && threads.length === 0 && (
        <div className="flex flex-col items-center justify-center py-12 text-subtle-foreground">
          <MessagesSquare size={32} className="mb-3 opacity-30" />
          <p className="text-sm font-medium">아직 스레드가 없습니다</p>
          <p className="mt-1 text-xs text-faint-foreground">메시지에 답글을 달면 스레드가 생깁니다</p>
        </div>
      )}
      {threads.map((t) => {
        const unread = unreadParentIds.has(t.id);
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onOpenThread(t.id)}
            className="block w-full border-b border-border-strong/50 px-4 py-3 text-left transition-colors duration-150 hover:bg-surface-hover"
          >
            <div className="flex items-center gap-2">
              <Avatar userId={t.author.id} name={t.author.name} avatarUrl={t.author.avatarUrl} size="sm" />
              <span className="truncate text-sm font-medium text-orange-600 dark:text-orange-400">{t.author.name}</span>
              <span className="ml-auto shrink-0 text-[10px] text-faint-foreground">{formatRelativeTime(t.lastReplyAt)}</span>
            </div>
            <div className="mt-1.5 line-clamp-2 text-sm text-hover-foreground">
              <MarkdownContent content={t.content} onUserMentionClick={onUserMentionClick} onGroupMentionClick={onGroupMentionClick} onChannelMentionClick={onChannelMentionClick} />
            </div>
            <div className="mt-1.5 flex items-center gap-2 text-[11px] text-subtle-foreground">
              {unread && <span className="h-1.5 w-1.5 rounded-full bg-orange-500" aria-label="새 답글" />}
              <span>답글 {t.replyCount}</span>
            </div>
          </button>
        );
      })}
    </RightSidebarShell>
  );
}
