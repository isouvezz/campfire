'use client';

import { useCallback, useEffect, useState } from 'react';
import { AtSign, Inbox, MessageSquare, CheckCheck, Users, Loader2 } from 'lucide-react';
import type { ThreadReplyNotification } from '../hooks/useThreadReplyNotifications';
import { mentionLinksToPlainText } from '@campfire/shared';
import { useReadMentions, mentionKey } from '../hooks/useReadMentions';
import { isNotificationInScope } from '../lib/notification-scope';
import { Avatar } from '@/components/ui/Avatar';
import { RightSidebarShell } from './RightSidebarShell';

interface MentionItem {
  id: string;
  kind: 'user' | 'group';
  notificationId?: string;
  isRead?: boolean;
  channelId: string;
  channelName: string;
  classId: string;
  channelType: string;
  userId: string;
  userName: string;
  userAvatarUrl?: string | null;
  content: string;
  groupNames?: string[];
  groupSlugs?: string[];
  createdAt: string;
  threadId?: string | null;
}

type InboxItem =
  | { kind: 'mention'; data: MentionItem; sortKey: string }
  | { kind: 'thread'; data: ThreadReplyNotification; sortKey: string };

interface NotificationInboxProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigate?: (target: { channelId: string; messageId: string; parentMessageId?: string; classId: string | null; isDirectMessage: boolean }) => void;
  threadNotifications: ThreadReplyNotification[];
  onMarkRead: (notificationId: string) => Promise<void>;
  /** classId 전달 시 해당 클래스(+DM)만 서버에서 읽음 처리. null이면 전체. */
  onMarkAllRead: (classId: string | null) => Promise<void>;
  /** 현재 열린 클래스 — 이 클래스의 알림만 표시. null/undefined면 필터 안 함(전부 표시). */
  currentClassId?: string | null;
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

export function NotificationInbox({ isOpen, onClose, onNavigate, threadNotifications, onMarkRead, onMarkAllRead, currentClassId }: NotificationInboxProps) {
  const [mentions, setMentions] = useState<MentionItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const { isRead: isMentionDismissed, markRead: markMentionsRead } = useReadMentions();

  // 멘션 미열람 여부: 로컬 dismiss 안 됐고, (그룹=서버 isRead false / 사용자=기본 미열람).
  const isMentionUnread = useCallback(
    (m: MentionItem) => !isMentionDismissed(mentionKey(m)) && (m.kind === 'group' ? m.isRead === false : true),
    [isMentionDismissed],
  );

  const fetchMentions = useCallback(async () => {
    setIsLoading(true);
    setError(false);
    try {
      const res = await fetch('/api/v1/mentions?limit=30');
      if (!res.ok) {
        setError(true);
      } else {
        const json = await res.json() as { data: MentionItem[] };
        setMentions(json.data);
      }
    } catch {
      setError(true);
    }
    setIsLoading(false);
  }, []);

  useEffect(() => {
    if (isOpen) void fetchMentions();
  }, [isOpen, fetchMentions]);

  if (!isOpen) return null;

  // 현재 열린 클래스의 멘션만 표시(스레드 답글은 호출부에서 이미 스코프해 전달). DM은 항상 표시.
  const visibleMentions = mentions.filter((m) => isNotificationInScope(m, currentClassId));

  const mentionItems: InboxItem[] = visibleMentions.map((m) => ({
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

  const hasUnread = threadNotifications.some((n) => !n.isRead) || visibleMentions.some(isMentionUnread);

  const handleMarkAll = async () => {
    if (markingAll) return;
    setMarkingAll(true);
    try {
      await onMarkAllRead(currentClassId ?? null); // 현재 클래스(+DM) 서버 알림 읽음 처리
      markMentionsRead(visibleMentions.map(mentionKey)); // 현재 클래스 멘션만 UI 즉시 해제
    } finally {
      setMarkingAll(false);
    }
  };

  return (
    <RightSidebarShell
      icon={<AtSign size={14} />}
      title="내 알림"
      onClose={onClose}
      closeLabel="알림 닫기"
      headerActions={
        hasUnread ? (
          <button
            onClick={() => void handleMarkAll()}
            disabled={markingAll}
            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-hover hover:text-foreground-strong disabled:opacity-50"
            title="모두 읽음 처리"
            aria-label="모두 읽음 처리"
          >
            {markingAll ? <Loader2 size={14} className="animate-spin" /> : <CheckCheck size={14} />}
          </button>
        ) : undefined
      }
    >
        {isLoading && (
          <div className="space-y-0">
            {[1, 2, 3].map((i) => (
              <div key={i} className="animate-pulse border-b border-border-strong/50 px-4 py-3">
                <div className="flex items-center gap-2">
                  <div className="h-6 w-6 rounded-full bg-control/50" />
                  <div className="h-3 w-20 rounded bg-control/50" />
                  <div className="ml-auto h-2.5 w-10 rounded bg-hover/50" />
                </div>
                <div className="mt-2 h-2.5 w-16 rounded bg-hover/40" />
                <div className="mt-1.5 h-3 w-full rounded bg-control/30" />
              </div>
            ))}
          </div>
        )}

        {!isLoading && error && (
          <div className="flex flex-col items-center justify-center py-12 text-subtle-foreground">
            <Inbox size={32} className="mb-2 opacity-50" />
            <p className="text-sm">알림을 불러오지 못했습니다</p>
            <button
              onClick={() => void fetchMentions()}
              className="mt-3 rounded-md bg-control px-3 py-1.5 text-xs text-foreground-bright transition-colors hover:bg-control-strong"
            >
              다시 시도
            </button>
          </div>
        )}

        {!isLoading && !error && allItems.length === 0 && (
          <div className="flex flex-col items-center justify-center py-12 text-subtle-foreground">
            <Inbox size={32} className="mb-2 opacity-50" />
            <p className="text-sm">새 알림이 없습니다</p>
          </div>
        )}

        {!isLoading && !error && allItems.map((item) => {
          if (item.kind === 'mention') {
            const m = item.data;
            const isGroup = m.kind === 'group';
            const isUnread = isMentionUnread(m);
            return (
              <button
                key={`mention-${isGroup ? m.notificationId ?? m.id : m.id}`}
                onClick={() => {
                  markMentionsRead([mentionKey(m)]);
                  if (isGroup && m.notificationId) void onMarkRead(m.notificationId);
                  onNavigate?.({ channelId: m.channelId, messageId: m.id, parentMessageId: m.threadId ?? undefined, classId: m.classId, isDirectMessage: m.channelType === 'DM' });
                  onClose();
                }}
                className={`relative w-full border-b border-border-strong/50 py-3 pl-5 pr-4 text-left transition-all duration-150 hover:bg-surface-hover ${isUnread ? 'bg-orange-500/5' : ''}`}
              >
                {isUnread && (
                  <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-orange-500" />
                )}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Avatar userId={m.userId} name={m.userName} avatarUrl={m.userAvatarUrl} size="sm" />
                    <span className={`truncate text-sm font-medium ${isUnread ? 'text-foreground-strong' : 'text-foreground-bright'}`}>{m.userName}</span>
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-orange-600/20 px-1 py-0.5 text-[9px] font-semibold uppercase text-orange-700 dark:text-orange-400">
                      {isGroup ? <Users size={8} /> : null}
                      <span>멘션</span>
                    </span>
                  </div>
                  <span className="shrink-0 text-[10px] text-faint-foreground">{formatRelative(m.createdAt)}</span>
                </div>
                <div className="mt-1.5 flex items-center gap-1.5 text-[11px] text-subtle-foreground">
                  <span>#</span>
                  <span>{m.channelName}</span>
                  {isGroup && m.groupSlugs && m.groupSlugs.length > 0 && (
                    <span className="ml-1 truncate font-mono text-orange-700/80 dark:text-orange-400/80">
                      {m.groupSlugs.map((s) => `@@${s}`).join(' ')}
                    </span>
                  )}
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{mentionLinksToPlainText(m.content)}</p>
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
                onNavigate?.({ channelId: n.channelId, messageId: n.messageId, parentMessageId: n.parentMessageId, classId: n.classId, isDirectMessage: n.channelType === 'DM' });
                onClose();
              }}
              className={`relative w-full border-b border-border-strong/50 py-3 pl-5 pr-4 text-left transition-all duration-150 hover:bg-surface-hover ${isUnread ? 'bg-orange-500/5' : ''}`}
            >
              {isUnread && (
                <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-orange-500" />
              )}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Avatar userId={n.replyAuthor.id} name={n.replyAuthor.name} avatarUrl={n.replyAuthor.avatarUrl} size="sm" />
                  <span className={`text-sm font-medium ${isUnread ? 'text-foreground-strong' : 'text-foreground-bright'}`}>{n.replyAuthor.name}</span>
                  <div className="flex items-center gap-0.5 rounded bg-orange-600/20 px-1 py-0.5 text-[9px] font-semibold uppercase text-orange-700 dark:text-orange-400">
                    <MessageSquare size={8} />
                    <span>답글</span>
                  </div>
                </div>
                <span className="text-[10px] text-faint-foreground">{formatRelative(n.createdAt)}</span>
              </div>
              <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{n.replyPreview}</p>
            </button>
          );
        })}
    </RightSidebarShell>
  );
}
