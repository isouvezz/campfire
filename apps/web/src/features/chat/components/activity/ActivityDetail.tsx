'use client';

import type { Socket } from 'socket.io-client';
import { ThreadPanel } from '../ThreadPanel';
import { ChatPanel } from '../ChatPanel';
import { MentionContextView } from './MentionContextView';
import { resolveDetailKind, type ActivityItem, type DmActivityItem } from '../../lib/activity';

export function ActivityDetail({
  item,
  classId,
  currentUserId,
  onJumpToChannel,
  onClose,
  socket = null,
}: {
  item: ActivityItem | null;
  classId: string;
  currentUserId: string;
  onJumpToChannel: (channelId: string, messageId: string) => void;
  onClose: () => void;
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
    const dmItem = item as DmActivityItem;
    return (
      <ChatPanel
        channelId={target.dmChannelId}
        channelName={dmItem.otherUser.name}
        classId={classId}
        socket={socket}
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
    />
  );
}
