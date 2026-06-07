'use client';

import { useState, type ReactNode } from 'react';
import { Star, ChevronDown, ChevronRight } from 'lucide-react';
import {
  DndContext,
  closestCenter,
  type DragEndEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import type { ChannelDto } from '@campfire/shared';

interface FavoritesSectionProps {
  /** sorted by favoritePosition ascending */
  favorites: ChannelDto[];
  /** render function for each channel row (parent supplies SortableChannelItem or equivalent) */
  renderChannel: (channel: ChannelDto) => ReactNode;
  /** called with new channelIds order after a drag completes */
  onReorder: (channelIds: string[]) => void;
}

export function FavoritesSection({ favorites, renderChannel, onReorder }: FavoritesSectionProps) {
  const [collapsed, setCollapsed] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  if (favorites.length === 0) return null;

  function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIndex = favorites.findIndex((ch) => ch.id === active.id);
    const newIndex = favorites.findIndex((ch) => ch.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    const reordered = arrayMove(favorites, oldIndex, newIndex);
    onReorder(reordered.map((ch) => ch.id));
  }

  return (
    <div className="px-2 py-2">
      <button
        type="button"
        onClick={() => setCollapsed((v) => !v)}
        className="flex w-full items-center gap-1.5 px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground-bright"
      >
        <Star size={12} className="text-orange-600 dark:text-orange-400" fill="currentColor" />
        <span>즐겨찾기</span>
        <span className="ml-auto">
          {collapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
        </span>
      </button>

      {!collapsed && (
        <DndContext collisionDetection={closestCenter} onDragEnd={handleDragEnd} sensors={sensors}>
          <SortableContext items={favorites.map((ch) => ch.id)} strategy={verticalListSortingStrategy}>
            <ul className="mt-1 space-y-px">
              {/* renderChannel(SortableChannelItem)이 자체적으로 <li>를 렌더하므로 감싸지 않는다
                  (감싸면 <li><li> 중첩 → 잘못된 DOM/하이드레이션 경고 + drag 노드가 엉뚱한 요소에 걸림). */}
              {favorites.map((ch) => renderChannel(ch))}
            </ul>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}
