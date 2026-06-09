'use client';

import { mentionLinksToPlainText } from '@campfire/shared';
import { Avatar } from '@/components/ui/Avatar';
import { formatActivityTime } from '../_lib';
import type { ActivityItem } from '../../lib/activity';

function title(item: ActivityItem): string {
  if (item.type === 'dm') return item.otherUser.name;
  if (item.type === 'thread') return item.root.userName;
  return item.author.name;
}

function preview(item: ActivityItem): string {
  const raw =
    item.type === 'dm' ? item.lastMessageContent : item.type === 'thread' ? item.root.content : item.content;
  // 멘션/채널/그룹 마크다운 토큰([@이름](mention:id) 등)을 평문(@이름)으로 환원 — 목록 미리보기용.
  return mentionLinksToPlainText(raw);
}

function itemAvatarUrl(item: ActivityItem): string | null {
  if (item.type === 'dm') return item.otherUser.avatarUrl ?? null;
  if (item.type === 'thread') return item.participants[0]?.avatarUrl ?? null;
  return item.author.avatarUrl ?? null;
}

function itemUserId(item: ActivityItem): string | null {
  if (item.type === 'dm') return item.otherUser.id;
  if (item.type === 'thread') return item.participants[0]?.id ?? null;
  return item.author.id;
}

export function ActivityItemRow({
  item,
  selected,
  onClick,
}: {
  item: ActivityItem;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={selected ? 'true' : undefined}
      className={`flex w-full gap-3 border-b border-border-strong/50 px-4 py-3 text-left transition-colors ${
        selected ? 'bg-campfire-500/10 dark:bg-surface-active' : 'hover:bg-hover'
      }`}
    >
      <Avatar
        userId={itemUserId(item)}
        name={title(item)}
        avatarUrl={itemAvatarUrl(item)}
        size="sm"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium text-foreground-strong">{title(item)}</span>
          {item.channelName && item.type !== 'dm' && (
            <span className="truncate text-xs text-subtle-foreground">#{item.channelName}</span>
          )}
          <span className="ml-auto shrink-0 text-xs text-subtle-foreground">
            {formatActivityTime(new Date(item.sortTime).toISOString())}
          </span>
          {item.unread && (
            <span data-testid="activity-unread-dot" className="size-2 shrink-0 rounded-full bg-orange-500" />
          )}
        </div>
        <p className="truncate text-sm text-subtle-foreground">{preview(item)}</p>
        {item.type === 'thread' && (
          <span className="text-xs text-orange-600 dark:text-orange-400">답글 {item.replyCount}</span>
        )}
      </div>
    </button>
  );
}
