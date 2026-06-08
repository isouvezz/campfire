'use client';

import { useState } from 'react';
import type { Socket } from 'socket.io-client';
import { useActivityFeed, type ActivityTab } from '../../hooks/useActivityFeed';
import { ActivityItemRow } from './ActivityItemRow';
import { filterUnread, activityDedupeKey, type ActivityItem } from '../../lib/activity';

const TABS: { key: ActivityTab; label: string }[] = [
  { key: 'all', label: '전체' },
  { key: 'dm', label: 'DM' },
  { key: 'mention', label: '멘션' },
  { key: 'thread', label: '스레드' },
];

export function ActivityList({
  classId,
  selectedKey,
  onSelect,
  onTabChange,
  socket,
  currentUserId,
}: {
  classId: string;
  selectedKey: string | null;
  onSelect: (item: ActivityItem) => void;
  onTabChange?: (tab: ActivityTab) => void;
  socket?: Socket | null;
  currentUserId?: string;
}) {
  const [tab, setTab] = useState<ActivityTab>('all');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const { items, isLoading, error, reload, markRead } = useActivityFeed({ tab, classId, enabled: true, socket, currentUserId });
  const shown = filterUnread(items, unreadOnly);

  return (
    <div className="flex h-full flex-col">
      <div role="tablist" className="flex gap-1 border-b border-border-strong/50 px-2 pt-2">
        {TABS.map((t) => (
          <button
            key={t.key}
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => { setTab(t.key); onTabChange?.(t.key); }}
            className={`rounded-t-md px-3 py-2 text-sm ${
              tab === t.key
                ? 'border-b-2 border-campfire-500 font-medium text-foreground-strong'
                : 'text-hover-foreground hover:text-foreground-strong'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-end px-3 py-2">
        <label className="flex items-center gap-2 text-xs text-subtle-foreground">
          <input
            role="switch"
            aria-checked={unreadOnly}
            aria-label="읽지 않은 항목"
            type="checkbox"
            checked={unreadOnly}
            onChange={(e) => setUnreadOnly(e.target.checked)}
          />
          읽지 않은 항목
        </label>
      </div>
      <div className="flex-1 overflow-y-auto">
        {isLoading && (
          <p className="px-4 py-3 text-sm text-subtle-foreground">불러오는 중…</p>
        )}
        {error && (
          <button onClick={reload} className="px-4 py-3 text-sm text-red-500">
            불러오기 실패 — 재시도
          </button>
        )}
        {!isLoading && !error && shown.length === 0 && (
          <p className="px-4 py-6 text-center text-sm text-subtle-foreground">활동이 없습니다</p>
        )}
        {shown.map((item) => {
          const key = activityDedupeKey(item);
          return (
            <ActivityItemRow
              key={key}
              item={item}
              selected={selectedKey === key}
              onClick={() => { markRead(item); onSelect(item); }}
            />
          );
        })}
      </div>
    </div>
  );
}
