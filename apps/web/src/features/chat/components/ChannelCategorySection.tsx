'use client';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { ChannelCategoryHeader } from './ChannelCategoryHeader';
import type { ReactNode } from 'react';

interface ChannelLike { id: string; }

interface Props {
  classId: string;
  /** null = "기본" 섹션 (no header) */
  category: { id: string; name: string } | null;
  channels: ChannelLike[];
  collapsed: boolean;
  canEdit: boolean;
  onToggle: () => void;
  /** Render-prop for actual channel item rendering — keeps this component focused */
  renderChannel: (channel: ChannelLike) => ReactNode;
}

function EmptyDroppable({ id }: { id: string }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div
      ref={setNodeRef}
      data-testid={`empty-category-${id}`}
      className={`mx-2 my-1 rounded-md border border-dashed px-2 py-3 text-xs text-zinc-500 transition-colors ${
        isOver ? 'border-zinc-400 bg-zinc-700/40 text-zinc-300' : 'border-zinc-700'
      }`}
    >
      여기로 채널을 끌어다 놓으세요
    </div>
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
}: Props) {
  if (!category) {
    return (
      <SortableContext
        items={channels.map((c) => c.id)}
        strategy={verticalListSortingStrategy}
        id="__default__"
      >
        {channels.map((ch) => renderChannel(ch))}
      </SortableContext>
    );
  }
  return (
    <div>
      <ChannelCategoryHeader
        classId={classId}
        categoryId={category.id}
        name={category.name}
        collapsed={collapsed}
        canEdit={canEdit}
        onToggle={onToggle}
      />
      {!collapsed && (
        <SortableContext
          items={channels.map((c) => c.id)}
          strategy={verticalListSortingStrategy}
          id={category.id}
        >
          {channels.length === 0
            ? <EmptyDroppable id={category.id} />
            : channels.map((ch) => renderChannel(ch))}
        </SortableContext>
      )}
    </div>
  );
}
