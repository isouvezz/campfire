'use client';
import { useState } from 'react';
import { useUpdateChannelCategory } from '../hooks/useUpdateChannelCategory';
import { useDeleteChannelCategory } from '../hooks/useDeleteChannelCategory';

interface Props {
  classId: string;
  categoryId: string;
  name: string;
  collapsed: boolean;
  canEdit: boolean;
  onToggle: () => void;
}

export function ChannelCategoryHeader({ classId, categoryId, name, collapsed, canEdit, onToggle }: Props) {
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(name);
  const update = useUpdateChannelCategory(classId);
  const del = useDeleteChannelCategory(classId);

  const handleSave = () => {
    const trimmed = editName.trim();
    if (trimmed && trimmed !== name) {
      update.mutate({ id: categoryId, name: trimmed });
    }
    setEditing(false);
  };

  if (editing) {
    return (
      <div className="px-2 py-1">
        <input
          value={editName}
          onChange={(e) => setEditName(e.target.value)}
          onBlur={handleSave}
          onKeyDown={(e) => {
            if (e.key === 'Enter') handleSave();
            if (e.key === 'Escape') { setEditName(name); setEditing(false); }
          }}
          autoFocus
          maxLength={50}
          className="w-full bg-zinc-800 text-xs uppercase font-medium text-zinc-300 px-1 outline-none"
        />
      </div>
    );
  }

  return (
    <div className="group flex items-center px-2 py-1 hover:bg-zinc-900/50">
      <button
        type="button"
        onClick={onToggle}
        className="mr-1 text-zinc-500 hover:text-zinc-300"
        aria-label={collapsed ? '펼치기' : '접기'}
      >
        {collapsed ? '▶' : '▼'}
      </button>
      <span className="flex-1 text-xs font-medium uppercase tracking-wide text-zinc-400">{name}</span>
      {canEdit && (
        <div className="hidden gap-1 group-hover:flex">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="text-xs text-zinc-500 hover:text-zinc-300"
            aria-label="이름 변경"
          >
            ✏️
          </button>
          <button
            type="button"
            onClick={() => {
              if (window.confirm(`"${name}" 카테고리를 삭제하시겠습니까? 안의 채널은 기본 섹션으로 이동합니다.`)) {
                del.mutate(categoryId);
              }
            }}
            className="text-xs text-zinc-500 hover:text-red-400"
            aria-label="카테고리 삭제"
          >
            🗑
          </button>
        </div>
      )}
    </div>
  );
}
