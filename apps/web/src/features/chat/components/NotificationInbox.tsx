'use client';

import { useCallback, useEffect, useState } from 'react';
import { X, Inbox, MessageSquare, CheckCheck, Users } from 'lucide-react';
import type { ThreadReplyNotification } from '../hooks/useThreadReplyNotifications';
import { Avatar } from '@/components/ui/Avatar';

interface MentionItem {
  id: string;
  kind: 'user' | 'group';
  notificationId?: string;
  isRead?: boolean;
  channelId: string;
  channelName: string;
  classId: string;
  userId: string;
  userName: string;
  userAvatarUrl?: string | null;
  content: string;
  groupNames?: string[];
  groupSlugs?: string[];
  createdAt: string;
}

type InboxItem =
  | { kind: 'mention'; data: MentionItem; sortKey: string }
  | { kind: 'thread'; data: ThreadReplyNotification; sortKey: string };

interface NotificationInboxProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate?: (channelId: string, messageId: string, parentMessageId?: string) => void;
  threadNotifications: ThreadReplyNotification[];
  onMarkRead: (notificationId: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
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

export function NotificationInbox({ isOpen, onClose, onNavigate, threadNotifications, onMarkRead, onMarkAllRead }: NotificationInboxProps) {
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
    if (isOpen) void fetchMentions();
  }, [isOpen, fetchMentions]);

  if (!isOpen) return null;

  const mentionItems: InboxItem[] = mentions.map((m) => ({
    kind: 'mention',
    data: m,
    sortKey: m.createdAt,
  }));

  const threadItems: InboxItem[] = threadNotifications.map((n) => ({
    kind: 'thread',
    data: n,
    sortKey: n.createdAt,
  }));

  const allItems: InboxItem[] = [...mentionItems, ...threadItems].sort(
    (a, b) => new Date(b.sortKey).getTime() - new Date(a.sortKey).getTime(),
  );

  const hasUnread = threadNotifications.some((n) => !n.isRead);

  return (
    <div className="flex h-full w-full flex-col border-l border-[#202225] bg-[#2c2e35] md:w-80">
      {/* 헤더 */}
      <div className="flex items-center justify-between border-b border-[#202225] bg-[#2c2e35]/50 px-4 py-3">
        <div className="flex items-center gap-2">
          <Inbox size={16} className="text-zinc-400" />
          <h3 className="text-sm font-semibold text-white">내 알림</h3>
        </div>
        <div className="flex items-center gap-1">
          {hasUnread && (
            <button
              onClick={() => void onMarkAllRead()}
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-white"
              title="모두 읽음 처리"
            >
              <CheckCheck size={15} />
            </button>
          )}
          <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-800 hover:text-white" aria-label="알림 닫기">
            <X size={16} />
          </button>
        </div>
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

        {!isLoading && allItems.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-zinc-500">
            <Inbox size={32} className="mb-2 opacity-50" />
            <p className="text-sm">새 알림이 없습니다</p>
          </div>
        )}

        {!isLoading && allItems.map((item) => {
          if (item.kind === 'mention') {
            const m = item.data;
            const isGroup = m.kind === 'group';
            const isUnread = isGroup && m.isRead === false;
            return (
              <button
                key={`mention-${isGroup ? m.notificationId ?? m.id : m.id}`}
                onClick={() => {
                  onNavigate?.(m.channelId, m.id);
                  onClose();
                }}
                className={`relative w-full border-b border-[#202225]/50 px-4 py-3 text-left transition-all duration-150 hover:bg-[#35373c] ${isUnread ? 'bg-orange-500/5' : ''}`}
              >
                {isUnread && (
                  <span className="absolute left-1.5 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-orange-500" />
                )}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Avatar userId={m.userId} name={m.userName} avatarUrl={m.userAvatarUrl} size="sm" />
                    <span className={`text-sm font-medium ${isUnread ? 'text-white' : 'text-zinc-200'}`}>{m.userName}</span>
                    {isGroup ? (
                      <div className="flex items-center gap-0.5 rounded bg-orange-600/20 px-1 py-0.5 text-[9px] font-semibold uppercase text-orange-400">
                        <Users size={8} />
                        <span>그룹</span>
                      </div>
                    ) : (
                      <span className="rounded bg-blue-600/20 px-1 py-0.5 text-[9px] font-semibold uppercase text-blue-400">멘션</span>
                    )}
                  </div>
                  <span className="text-[10px] text-zinc-600">{formatRelative(m.createdAt)}</span>
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-zinc-500">
                  <span>#</span>
                  <span>{m.channelName}</span>
                  {isGroup && m.groupSlugs && m.groupSlugs.length > 0 && (
                    <span className="ml-1 truncate font-mono text-orange-400/80">
                      {m.groupSlugs.map((s) => `@@${s}`).join(' ')}
                    </span>
                  )}
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-zinc-400">{m.content}</p>
              </button>
            );
          }

          const n = item.data;
          const isUnread = !n.isRead;
          return (
            <button
              key={`thread-${n.notificationId}`}
              onClick={() => {
                void onMarkRead(n.notificationId);
                onNavigate?.(n.channelId, n.messageId, n.parentMessageId);
                onClose();
              }}
              className={`relative w-full border-b border-[#202225]/50 px-4 py-3 text-left transition-all duration-150 hover:bg-[#35373c] ${isUnread ? 'bg-orange-500/5' : ''}`}
            >
              {isUnread && (
                <span className="absolute left-1.5 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-orange-500" />
              )}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Avatar userId={n.replyAuthor.id} name={n.replyAuthor.name} avatarUrl={n.replyAuthor.avatarUrl} size="sm" />
                  <span className={`text-sm font-medium ${isUnread ? 'text-white' : 'text-zinc-200'}`}>{n.replyAuthor.name}</span>
                  <div className="flex items-center gap-0.5 rounded bg-orange-600/20 px-1 py-0.5 text-[9px] font-semibold uppercase text-orange-400">
                    <MessageSquare size={8} />
                    <span>답글</span>
                  </div>
                </div>
                <span className="text-[10px] text-zinc-600">{formatRelative(n.createdAt)}</span>
              </div>
              <p className="mt-1 line-clamp-2 text-sm text-zinc-400">{n.replyPreview}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
