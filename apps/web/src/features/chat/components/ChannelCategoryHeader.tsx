'use client';
import { useState, type ReactNode } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ChevronDown, ChevronRight, GripVertical, Pencil, Trash2 } from 'lucide-react';
import { useUpdateChannelCategory } from '../hooks/useUpdateChannelCategory';
import { useDeleteChannelCategory } from '../hooks/useDeleteChannelCategory';
import { useToast } from '@/components/ui/Toast';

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
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(name);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  const update = useUpdateChannelCategory(classId);
  const del = useDeleteChannelCategory(classId);
  const { toast } = useToast();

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

  const handleSave = () => {
    if (!categoryId) { setEditing(false); return; }
    const trimmed = editName.trim();
    if (!trimmed || trimmed === name) { setEditing(false); return; }
    setSaving(true);
    update.mutate({ id: categoryId, name: trimmed })
      .then(() => { setEditing(false); })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : '이름 변경 실패';
        toast(msg, 'error');
        setEditName(name);
        setEditing(false);
      })
      .finally(() => { setSaving(false); });
  };

  if (editing && categoryId) {
    return (
      <div className="px-2 py-0.5">
        <input
          name="channel-category-name"
          value={editName}
          onChange={(e) => setEditName(e.target.value)}
          onBlur={handleSave}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSave();
            if (e.key === 'Escape') { setEditName(name); setEditing(false); }
          }}
          autoFocus
          disabled={saving}
          maxLength={50}
          className="w-full rounded bg-zinc-800 px-1.5 py-0.5 text-[12px] text-zinc-200 outline-none ring-1 ring-orange-500/50 disabled:opacity-60"
        />
      </div>
    );
  }

  if (confirmingDelete && categoryId) {
    return (
      <div className="flex items-center gap-1.5 px-2 py-0.5">
        <span className="flex-1 text-[11px] text-red-400 truncate">"{name}" 삭제?</span>
        <button
          type="button"
          disabled={deleting}
          onClick={() => {
            setDeleting(true);
            del.mutate(categoryId)
              .then(() => { setConfirmingDelete(false); })
              .catch((err: unknown) => {
                const msg = err instanceof Error ? err.message : '카테고리 삭제 실패';
                toast(msg, 'error');
              })
              .finally(() => { setDeleting(false); });
          }}
          className="rounded bg-red-600 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {deleting ? '삭제 중…' : '삭제'}
        </button>
        <button
          type="button"
          disabled={deleting}
          onClick={() => setConfirmingDelete(false)}
          className="rounded px-1.5 py-0.5 text-[10px] text-zinc-400 hover:text-zinc-200 disabled:cursor-not-allowed disabled:opacity-50"
        >
          취소
        </button>
      </div>
    );
  }

  return (
    <div ref={sortable.setNodeRef} style={style} className="group flex items-center gap-0.5 px-1 py-0.5" data-unread-jump={collapsed && (collapsedUnread ?? 0) > 0 ? '' : undefined}>
      {showActions && (
        <button
          type="button"
          {...sortable.attributes}
          {...sortable.listeners}
          className="hidden cursor-grab text-zinc-600 group-hover:inline-flex active:cursor-grabbing"
          aria-label="카테고리 위치 이동"
          title="드래그로 위치 이동"
        >
          <GripVertical size={11} />
        </button>
      )}
      <button
        type="button"
        onClick={onToggle}
        className="flex flex-1 items-center gap-1 text-[12px] text-zinc-500 hover:text-zinc-300"
        aria-label={collapsed ? '펼치기' : '접기'}
      >
        <span className="truncate text-left">{name}</span>
        {collapsed ? <ChevronRight size={11} /> : <ChevronDown size={11} />}
        {collapsed && collapsedUnread != null && collapsedUnread > 0 && (
          <span className="ml-auto inline-flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-[#f04747] px-1 text-[9px] font-bold leading-none text-white">
            {collapsedUnread > 99 ? '99+' : collapsedUnread}
          </span>
        )}
      </button>
      {showActions && (
        <div className="flex gap-0.5 invisible group-hover:visible focus-within:visible">
          <button
            type="button"
            onClick={() => { setEditName(name); setEditing(true); }}
            className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300 focus-visible:bg-zinc-800 focus-visible:text-zinc-300"
            title="이름 변경"
            aria-label="이름 변경"
          >
            <Pencil size={11} />
          </button>
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-red-400 focus-visible:bg-zinc-800 focus-visible:text-red-400"
            title="카테고리 삭제"
            aria-label="카테고리 삭제"
          >
            <Trash2 size={11} />
          </button>
        </div>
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
    </div>
  );
}
