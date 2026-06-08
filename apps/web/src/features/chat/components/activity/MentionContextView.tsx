'use client';

import { useEffect, useState } from 'react';
import { MarkdownContent } from '../MarkdownContent';
import { Avatar } from '@/components/ui/Avatar';
import { formatRelativeTime } from '../_lib';
import type { MessageDto } from '@campfire/shared';

export function MentionContextView({
  channelId,
  messageId,
  channelName,
  onJumpToChannel,
  onOpenThread,
}: {
  channelId: string;
  messageId: string;
  channelName?: string;
  onJumpToChannel: (channelId: string, messageId: string) => void;
  onOpenThread?: (parentId: string) => void;
}) {
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(false);
    fetch(`/api/v1/channels/${channelId}/messages/${messageId}/context?limit=10`)
      .then((r) => {
        if (!r.ok) throw new Error();
        return r.json();
      })
      .then((j: { data: MessageDto[] }) => {
        if (alive) setMessages(j.data ?? []);
      })
      .catch(() => {
        if (alive) setError(true);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [channelId, messageId]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border-strong/50 px-4 py-3">
        <span className="font-medium text-foreground-strong">
          {channelName ? `#${channelName}` : '멘션'}
        </span>
        <button
          type="button"
          className="rounded-md bg-campfire-500 px-3 py-1.5 text-sm text-white hover:bg-campfire-600"
          onClick={() => onJumpToChannel(channelId, messageId)}
        >
          채널에서 보기 / 답장
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-3">
        {loading && (
          <p className="text-sm text-subtle-foreground">불러오는 중…</p>
        )}
        {error && (
          <p className="text-sm text-red-500">메시지를 불러올 수 없습니다.</p>
        )}
        {!loading &&
          !error &&
          messages.map((m) => (
            <div
              key={m.id}
              role={onOpenThread ? 'button' : undefined}
              tabIndex={onOpenThread ? 0 : undefined}
              onClick={onOpenThread ? () => onOpenThread(m.threadId ?? m.id) : undefined}
              onKeyDown={onOpenThread ? (e) => { if (e.key === 'Enter' || e.key === ' ') onOpenThread(m.threadId ?? m.id); } : undefined}
              className={`flex gap-3 rounded-md px-2 py-1.5 ${
                m.id === messageId
                  ? 'bg-campfire-500/10 dark:bg-surface-active'
                  : ''
              }${onOpenThread ? ' cursor-pointer hover:bg-hover' : ''}`}
            >
              <Avatar
                name={m.userName}
                avatarUrl={m.userAvatarUrl ?? null}
                userId={m.userId}
                size="sm"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-foreground-strong">
                    {m.userName}
                  </span>
                  <span className="text-xs text-subtle-foreground">
                    {formatRelativeTime(m.createdAt)}
                  </span>
                </div>
                <div className="text-sm text-foreground">
                  <MarkdownContent content={m.content} />
                </div>
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
