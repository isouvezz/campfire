'use client';

import type { Socket } from 'socket.io-client';
import { ThreadPanel } from '../ThreadPanel';
import { ChatPanel } from '../ChatPanel';
import { resolveDetailKind, type ActivityItem } from '../../lib/activity';

export function ActivityDetail({
  item,
  classId,
  currentUserId,
  onJumpToChannel: _onJumpToChannel,
  onClose,
  onMarkAsRead,
  onOpenThread,
  socket = null,
  resolveChannelMeta,
  classRole,
}: {
  item: ActivityItem | null;
  classId: string;
  currentUserId: string;
  onJumpToChannel: (channelId: string, messageId: string) => void;
  onClose: () => void;
  onMarkAsRead?: (channelId: string, messageId: string) => void;
  onOpenThread?: (parentId: string, highlightReplyId?: string) => void;
  socket?: Socket | null;
  resolveChannelMeta?: (channelId: string) => { channelType: string; isPrivate: boolean; canAccessContent: boolean } | undefined;
  classRole?: string;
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
        widthClassName="md:w-full md:max-w-none"
        hideHeader
        currentUserId={currentUserId}
        classId={classId}
        onClose={onClose}
      />
    );
  }

  if (target.kind === 'dm') {
    const dmChannelName = item.type === 'dm' ? item.otherUser.name : null;
    return (
      <ChatPanel
        embedded
        channelId={target.dmChannelId}
        channelName={dmChannelName}
        classId={classId}
        socket={socket}
        onMarkAsRead={onMarkAsRead}
        onRequestOpenThread={onOpenThread}
      />
    );
  }

  // channel (mention) — 전체 채팅을 멘션 메시지로 스크롤
  const meta = resolveChannelMeta?.(target.channelId);
  return (
    <ChatPanel
      embedded
      channelId={target.channelId}
      channelName={item.channelName ?? null}
      channelType={meta?.channelType}
      classRole={classRole}
      isPrivateChannel={meta?.isPrivate}
      canAccessContent={meta?.canAccessContent ?? true}
      classId={classId}
      socket={socket}
      onMarkAsRead={onMarkAsRead}
      targetMessageId={target.messageId}
      onRequestOpenThread={onOpenThread}
    />
  );
}
