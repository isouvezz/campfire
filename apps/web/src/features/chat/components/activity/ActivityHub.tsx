'use client';

import { useState } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { ActivityList } from './ActivityList';
import { ActivityDetail } from './ActivityDetail';
import { ThreadPanel } from '../ThreadPanel';
import { activityDedupeKey, type ActivityItem } from '../../lib/activity';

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

  const showBack = mobileView !== 'list';
  const handleBack = () => {
    if (pane3) {
      setPane3(null);
    } else {
      setMobileDetail(false);
    }
  };

  const handleSelect = (item: ActivityItem) => {
    setSelected(item);
    setMobileDetail(true);
    setPane3(null);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-border-strong/50 px-4 py-3">
        <div className="flex items-center gap-2">
          {showBack && (
            <button
              type="button"
              className="md:hidden"
              aria-label="뒤로"
              onClick={handleBack}
            >
              <ArrowLeft size={18} />
            </button>
          )}
          <h2 className="font-semibold text-foreground-strong">내 활동</h2>
        </div>
        <button type="button" aria-label="닫기" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1">
        <div
          className={`${mobileView === 'list' ? 'flex' : 'hidden'} w-full flex-col border-r border-border-strong/50 md:flex md:w-[360px] md:shrink-0`}
        >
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
        <div
          className={`${mobileView === 'detail' ? 'flex' : 'hidden'} min-w-0 flex-1 flex-col md:flex`}
        >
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
    </div>
  );
}
