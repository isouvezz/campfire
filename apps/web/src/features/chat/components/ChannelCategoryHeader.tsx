'use client';
import { useState, type ReactNode } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ChevronDown, ChevronRight, GripVertical, Settings } from 'lucide-react';
import { CategorySettingsModal } from '@/components/ui/CategorySettingsModal';

interface Props {
  classId: string;
  /** null = 기본 섹션 (rename/delete/reorder 불가) */
  categoryId: string | null;
  name: string;
  collapsed: boolean;
  canEdit: boolean;
  onToggle: () => void;
  /** 우측 액션 슬롯 — 기본 카테고리에서 [+ 채널] [+ 카테고리] 등 표시용 */
  rightActions?: ReactNode;
  /** collapsed 상태일 때 표시할 자식 채널 unread 합계 */
  collapsedUnread?: number;
}

export function ChannelCategoryHeader({ classId, categoryId, name, collapsed, canEdit, onToggle, rightActions, collapsedUnread }: Props) {
  const [showSettings, setShowSettings] = useState(false);

  const isDefault = categoryId === null;
  const showActions = canEdit && !isDefault;

  // 기본 카테고리는 sortable이 아니다 (id 없음). 다른 카테고리는 dnd-kit useSortable로 위치 이동.
  const sortable = useSortable({
    id: categoryId ?? `__default-header__`,
    disabled: isDefault || !canEdit,
  });
  const style = {
    transform: CSS.Transform.toString(sortable.transform),
    transition: sortable.transition,
    opacity: sortable.isDragging ? 0.5 : 1,
  };

  return (
    <div ref={sortable.setNodeRef} style={style} className="group flex items-center gap-0.5 px-1 py-0.5" data-unread-jump={collapsed && (collapsedUnread ?? 0) > 0 ? '' : undefined}>
      {showActions && (
        <button
          type="button"
          {...sortable.attributes}
          {...sortable.listeners}
          className="hidden shrink-0 cursor-grab text-faint-foreground group-hover:inline-flex active:cursor-grabbing"
          aria-label="카테고리 위치 이동"
          title="드래그로 위치 이동"
        >
          <GripVertical size={11} />
        </button>
      )}
      <button
        type="button"
        onClick={onToggle}
        className="flex min-w-0 flex-1 items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground-bright"
        aria-label={collapsed ? '펼치기' : '접기'}
      >
        <span className="min-w-0 truncate text-left">{name}</span>
        {collapsed ? <ChevronRight size={11} className="shrink-0" /> : <ChevronDown size={11} className="shrink-0" />}
        {collapsed && collapsedUnread != null && collapsedUnread > 0 && (
          <span className="ml-auto inline-flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-[#f04747] px-1 text-[9px] font-bold leading-none text-foreground-strong">
            {collapsedUnread > 99 ? '99+' : collapsedUnread}
          </span>
        )}
      </button>
      {showActions && (
        <button
          type="button"
          onClick={() => setShowSettings(true)}
          className="shrink-0 rounded p-1 text-subtle-foreground hover:bg-hover hover:text-hover-foreground focus-visible:bg-hover focus-visible:text-hover-foreground invisible group-hover:visible focus-within:visible [@media(hover:none)]:!visible"
          title="카테고리 설정"
          aria-label="카테고리 설정"
        >
          <Settings size={11} />
        </button>
      )}
      {rightActions && (
        // stopPropagation으로 dnd-kit drag start 충돌 방지 (모바일에서 버튼 클릭이
        // drag로 해석되어 모달 안 열림 회귀).
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
        >
          {rightActions}
        </div>
      )}
      {showSettings && categoryId && (
        <CategorySettingsModal
          isOpen={showSettings}
          classId={classId}
          categoryId={categoryId}
          categoryName={name}
          onClose={() => setShowSettings(false)}
        />
      )}
    </div>
  );
}
