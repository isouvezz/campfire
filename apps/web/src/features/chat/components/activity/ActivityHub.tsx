'use client';

import { useState } from 'react';
import { ArrowLeft, X, Hash, AtSign } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { ActivityList } from './ActivityList';
import { ActivityDetail } from './ActivityDetail';
import { ThreadPanel } from '../ThreadPanel';
import { activityDedupeKey, type ActivityItem } from '../../lib/activity';

function ActivityPaneHeader({
  icon,
  title,
  leading,
  actions,
}: {
  icon?: React.ReactNode;
  title: string;
  leading?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex h-12 shrink-0 items-center justify-between border-b border-border-strong bg-surface-panel/50 px-4">
      <div className="flex min-w-0 items-center gap-2">
        {leading}
        {icon && <span className="text-muted-foreground">{icon}</span>}
        <h3 className="truncate text-sm font-semibold text-foreground-strong">{title}</h3>
      </div>
      {actions}
    </div>
  );
}

export function ActivityHub({
  classId,
  currentUserId,
  onClose,
  onJumpToChannel,
  onMarkAsRead,
  socket = null,
}: {
  classId: string;
  currentUserId: string;
  onClose: () => void;
  onJumpToChannel: (channelId: string, messageId: string) => void;
  onMarkAsRead?: (channelId: string, messageId: string) => void;
  socket?: Socket | null;
}) {
  const [selected, setSelected] = useState<ActivityItem | null>(null);
  const [mobileDetail, setMobileDetail] = useState(false);
  const [pane3, setPane3] = useState<{ parentId: string; highlightReplyId?: string } | null>(null);
  const selectedKey = selected ? activityDedupeKey(selected) : null;

  const mobileView: 'list' | 'detail' | 'thread' = pane3
    ? 'thread'
    : mobileDetail
      ? 'detail'
      : 'list';

  const handleSelect = (item: ActivityItem) => {
    setSelected(item);
    setMobileDetail(true);
    // 멘션이 스레드 답글이면(부모 threadId) 채널 채팅(부모로 스크롤)과 함께 그 스레드를 pane3에 자동 오픈.
    if (item.type === 'mention' && item.threadId) {
      setPane3({ parentId: item.threadId, highlightReplyId: item.refMessageId });
    } else {
      setPane3(null);
    }
  };

  // pane2 헤더: thread 타입이면 ThreadPanel 자체 헤더 사용, dm/mention은 여기서 렌더.
  const pane2HasOwnHeader = selected?.type === 'thread';
  const showPane2Header = selected && !pane2HasOwnHeader;

  return (
    <div className="flex h-full">
      {/* pane1 */}
      <div
        className={`${mobileView === 'list' ? 'flex' : 'hidden'} w-full flex-col border-r border-border-strong/50 md:flex md:w-[360px] md:shrink-0`}
      >
        <ActivityPaneHeader
          title="내 활동"
          actions={
            <button
              type="button"
              aria-label="닫기"
              onClick={onClose}
              className="rounded-md p-1 text-muted-foreground hover:text-foreground-strong"
            >
              <X size={18} />
            </button>
          }
        />
        <div className="min-h-0 flex-1">
          <ActivityList
            classId={classId}
            selectedKey={selectedKey}
            onSelect={handleSelect}
            onTabChange={() => {
              setSelected(null);
              setPane3(null);
              setMobileDetail(false);
            }}
          />
        </div>
      </div>

      {/* pane2 */}
      <div
        className={`${mobileView === 'detail' ? 'flex' : 'hidden'} min-w-0 flex-1 flex-col md:flex`}
      >
        {showPane2Header && (
          <ActivityPaneHeader
            leading={
              <button
                type="button"
                aria-label="뒤로"
                onClick={() => setMobileDetail(false)}
                className="md:hidden rounded-md p-1 text-muted-foreground"
              >
                <ArrowLeft size={18} />
              </button>
            }
            icon={selected.type === 'dm' ? <AtSign size={14} /> : <Hash size={14} />}
            title={selected.type === 'dm' ? selected.otherUser.name : (selected.channelName ?? '')}
            actions={
              selected.type === 'mention' ? (
                <button
                  type="button"
                  onClick={() => onJumpToChannel(selected.channelId, selected.refMessageId)}
                  className="rounded-md px-2 py-1 text-xs text-muted-foreground hover:text-foreground-strong"
                >
                  채널 열기
                </button>
              ) : undefined
            }
          />
        )}
        <div className="min-h-0 flex-1">
          <ActivityDetail
            item={selected}
            classId={classId}
            currentUserId={currentUserId}
            onJumpToChannel={onJumpToChannel}
            onMarkAsRead={onMarkAsRead}
            onOpenThread={(parentId, highlightReplyId) => setPane3({ parentId, highlightReplyId })}
            onClose={() => {
              setSelected(null);
              setMobileDetail(false);
              setPane3(null);
            }}
            socket={socket}
          />
        </div>
      </div>

      {/* pane3 */}
      {pane3 && (
        <div
          className={`${mobileView === 'thread' ? 'flex' : 'hidden'} w-full flex-col md:flex md:w-[380px] md:shrink-0 md:border-l md:border-border-strong/50`}
        >
          <ThreadPanel
            parentMessageId={pane3.parentId}
            highlightReplyId={pane3.highlightReplyId}
            currentUserId={currentUserId}
            classId={classId}
            onClose={() => setPane3(null)}
          />
        </div>
      )}
    </div>
  );
}
