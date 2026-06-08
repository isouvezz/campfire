'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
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

  // '읽지않은' 필터 세션 스냅샷(L5): 토글 ON 전환·탭 변경 시 현재 unread 키들을 얼리고,
  // 그 동안 클릭으로 읽음 처리돼도(unread=false) 키가 스냅샷에 있으면 행을 유지 → 점프/하이라이트 유실 방지.
  // 새로 도착한 unread는 filterUnread가 item.unread로 합집합 처리해 표시한다.
  const frozenUnreadRef = useRef<Set<string>>(new Set());
  const snapshotUnread = (list: ActivityItem[]) =>
    new Set(list.filter((i) => i.unread).map(activityDedupeKey));

  const setUnreadOnlyWithSnapshot = (next: boolean) => {
    if (next) frozenUnreadRef.current = snapshotUnread(items);
    setUnreadOnly(next);
  };
  const selectTab = (next: ActivityTab) => {
    setTab(next);
    // 탭 전환은 선택을 리셋하므로 새 탭 기준으로 스냅샷도 다시 잡는다(ON일 때만 의미 있음).
    if (unreadOnly) frozenUnreadRef.current = snapshotUnread(items);
    onTabChange?.(next);
  };
  const onTablistKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const idx = TABS.findIndex((t) => t.key === tab);
    const delta = e.key === 'ArrowRight' ? 1 : -1;
    const next = TABS[(idx + delta + TABS.length) % TABS.length]!;
    selectTab(next.key);
    e.currentTarget.querySelector<HTMLButtonElement>(`#activity-tab-${next.key}`)?.focus();
  };

  const shown = filterUnread(items, unreadOnly, frozenUnreadRef.current);

  return (
    <div className="flex h-full flex-col">
      <div
        role="tablist"
        aria-label="내 활동 탭"
        onKeyDown={onTablistKeyDown}
        className="flex gap-1 border-b border-border-strong/50 px-2 pt-2"
      >
        {TABS.map((t) => (
          <button
            key={t.key}
            id={`activity-tab-${t.key}`}
            role="tab"
            aria-selected={tab === t.key}
            aria-controls="activity-tabpanel"
            tabIndex={tab === t.key ? 0 : -1}
            onClick={() => selectTab(t.key)}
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
            onChange={(e) => setUnreadOnlyWithSnapshot(e.target.checked)}
          />
          읽지 않은 항목
        </label>
      </div>
      <div
        role="tabpanel"
        id="activity-tabpanel"
        aria-labelledby={`activity-tab-${tab}`}
        tabIndex={0}
        className="flex-1 overflow-y-auto"
      >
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
