'use client';

import type { Socket } from 'socket.io-client';
import { ThreadPanel } from '../ThreadPanel';
import { ChatPanel } from '../ChatPanel';
import { MentionContextView } from './MentionContextView';
import { resolveDetailKind, type ActivityItem } from '../../lib/activity';

export function ActivityDetail({
  item,
  classId,
  currentUserId,
  onJumpToChannel,
  onClose,
  onMarkAsRead,
  onOpenThread,
  socket = null,
}: {
  item: ActivityItem | null;
  classId: string;
  currentUserId: string;
  onJumpToChannel: (channelId: string, messageId: string) => void;
  onClose: () => void;
  onMarkAsRead?: (channelId: string, messageId: string) => void;
  onOpenThread?: (parentId: string, highlightReplyId?: string) => void;
  socket?: Socket | null;
}) {
  if (!item) {
    return (
      <div data-testid="activity-empty" className="flex h-full items-center justify-center text-sm text-subtle-foreground">
        항목을 선택하세요
      </div>
    );
  }

  const target = resolveDetailKind(item);
  const dmChannelName = item.type === 'dm' ? item.otherUser.name : null;

  if (target.kind === 'thread') {
    return (
      <ThreadPanel
        parentMessageId={target.threadRootId}
        currentUserId={currentUserId}
        classId={classId}
        onClose={onClose}
      />
    );
  }

  if (target.kind === 'dm') {
    return (
      <ChatPanel
        channelId={target.dmChannelId}
        channelName={dmChannelName}
        classId={classId}
        socket={socket}
        onMarkAsRead={onMarkAsRead}
        onRequestOpenThread={onOpenThread}
        embedded
      />
    );
  }

  return (
    <MentionContextView
      channelId={target.channelId}
      messageId={target.messageId}
      channelName={item.channelName}
      onJumpToChannel={onJumpToChannel}
      onOpenThread={onOpenThread ? (pid) => onOpenThread(pid) : undefined}
    />
  );
}
