'use client';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { ChannelCategoryHeader } from './ChannelCategoryHeader';
import type { ReactNode } from 'react';

interface ChannelLike { id: string; }

interface Props {
  classId: string;
  /** null = 기본 섹션 */
  category: { id: string; name: string } | null;
  channels: ChannelLike[];
  collapsed: boolean;
  canEdit: boolean;
  onToggle: () => void;
  renderChannel: (channel: ChannelLike) => ReactNode;
  /** 카테고리 헤더 우측 액션 슬롯 — 기본 카테고리 [+ 채널] [+ 카테고리] 등 */
  rightActions?: ReactNode;
  /** collapsed 상태일 때 헤더에 표시할 자식 채널 unread 합계 */
  collapsedUnread?: number;
}

/** Empty-category droppable id format: `empty:${sortableContextId}`.
 * Separate id from the SortableContext id to avoid dnd-kit double-registration. */
export const emptyDroppableId = (sortableId: string) => `empty:${sortableId}`;

function EmptyDroppable({ sortableId }: { sortableId: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: emptyDroppableId(sortableId) });
  return (
    <div
      ref={setNodeRef}
      data-testid={`empty-category-${sortableId}`}
      className={`mx-1 my-0.5 h-5 rounded transition-colors ${
        isOver ? 'bg-orange-500/20' : ''
      }`}
      aria-hidden="true"
    />
  );
}

export function ChannelCategorySection({
  classId,
  category,
  channels,
  collapsed,
  canEdit,
  onToggle,
  renderChannel,
  rightActions,
  collapsedUnread,
}: Props) {
  const sortableId = category ? category.id : '__default__';
  const headerName = category ? category.name : '채널';

  return (
    <div className="mb-4 last:mb-0">
      <ChannelCategoryHeader
        classId={classId}
        categoryId={category?.id ?? null}
        name={headerName}
        collapsed={collapsed}
        canEdit={canEdit}
        onToggle={onToggle}
        rightActions={rightActions}
        collapsedUnread={collapsedUnread}
      />
      {!collapsed && (
        <SortableContext
          items={channels.map((c) => c.id)}
          strategy={verticalListSortingStrategy}
          id={sortableId}
        >
          {channels.length === 0 ? (
            <EmptyDroppable sortableId={sortableId} />
          ) : (
            <ul className="mt-0.5 space-y-px">
              {channels.map((ch) => renderChannel(ch))}
            </ul>
          )}
        </SortableContext>
      )}
    </div>
  );
}
