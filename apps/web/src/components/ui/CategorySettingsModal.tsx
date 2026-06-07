'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Trash2 } from 'lucide-react';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { useUpdateChannelCategory } from '@/features/chat/hooks/useUpdateChannelCategory';
import { useDeleteChannelCategory } from '@/features/chat/hooks/useDeleteChannelCategory';
import { useToast } from '@/components/ui/Toast';

interface CategorySettingsModalProps {
  isOpen: boolean;
  classId: string;
  categoryId: string;
  categoryName: string;
  onClose: () => void;
}

/** 카테고리 설정 모달 — 이름 변경 / 삭제 (채널 설정과 동일한 경험). */
export function CategorySettingsModal({ isOpen, classId, categoryId, categoryName, onClose }: CategorySettingsModalProps) {
  const [name, setName] = useState(categoryName);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const update = useUpdateChannelCategory(classId);
  const del = useDeleteChannelCategory(classId);
  const { toast } = useToast();

  useEffect(() => {
    if (isOpen) {
      setName(categoryName);
      setShowDeleteConfirm(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen, categoryName]);

  useEscClose(onClose);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();

  if (!isOpen || typeof document === 'undefined') return null;

  const trimmed = name.trim();
  const hasNameChange = Boolean(trimmed) && trimmed !== categoryName;

  function handleSave() {
    if (!hasNameChange) { onClose(); return; }
    setSaving(true);
    update.mutate({ id: categoryId, name: trimmed })
      .then(() => { onClose(); })
      .catch((err: unknown) => { toast(err instanceof Error ? err.message : '이름 변경 실패', 'error'); })
      .finally(() => { setSaving(false); });
  }

  function handleDelete() {
    setDeleting(true);
    del.mutate(categoryId)
      .then(() => { onClose(); })
      .catch((err: unknown) => {
        toast(err instanceof Error ? err.message : '카테고리 삭제 실패', 'error');
        setDeleting(false);
      });
  }

  return createPortal(
    // 단일 레이어(배경=정렬 컨테이너) — 딤드 클릭 시 닫힘. 내부 다이얼로그는 stopPropagation.
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 animate-fade-in" onClick={onClose}>
      <div
        ref={focusTrapRef}
        role="dialog"
        aria-modal="true"
        aria-label="카테고리 설정"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl border border-border-strong bg-surface shadow-2xl"
      >
        {/* 헤더 */}
        <div className="flex items-center justify-between border-b border-border-strong px-5 py-4">
          <h2 className="text-lg font-semibold text-foreground-strong">카테고리 설정</h2>
          <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong" aria-label="닫기">
            <X size={18} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-5">
          {/* 이름 변경 */}
          <div>
            <label htmlFor="categoryNameEdit" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              카테고리 이름
            </label>
            <input
              ref={inputRef}
              id="categoryNameEdit"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && hasNameChange && !saving) handleSave(); }}
              maxLength={50}
              disabled={saving}
              className="w-full rounded-lg bg-surface-panel px-3 py-2.5 text-sm text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 focus:ring-orange-500 disabled:opacity-60"
            />
          </div>

          {/* 저장 */}
          <div className="flex justify-end">
            <button
              onClick={handleSave}
              disabled={!hasNameChange || saving}
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? '저장 중…' : '변경사항 저장'}
            </button>
          </div>

          {/* 위험 영역 */}
          <div className="border-t border-control pt-4">
            <h3 className="text-sm font-medium text-red-600 dark:text-red-400">위험 영역</h3>
            <p className="mt-1 text-xs text-subtle-foreground">
              카테고리를 삭제해도 채널은 삭제되지 않고 기본 섹션으로 이동합니다.
            </p>
            {!showDeleteConfirm ? (
              <button
                onClick={() => setShowDeleteConfirm(true)}
                className="mt-3 flex items-center gap-1.5 rounded-lg border border-red-600/30 px-4 py-2 text-sm text-red-600 hover:bg-red-600/10 dark:text-red-400"
              >
                <Trash2 size={14} />
                <span>카테고리 삭제</span>
              </button>
            ) : (
              <div className="mt-3 flex items-center gap-2">
                <span className="text-xs text-red-600 dark:text-red-400">정말 삭제하시겠습니까?</span>
                <button
                  onClick={handleDelete}
                  disabled={deleting}
                  className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {deleting ? '삭제 중…' : '삭제'}
                </button>
                <button
                  onClick={() => setShowDeleteConfirm(false)}
                  disabled={deleting}
                  className="rounded-lg px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground-strong disabled:cursor-not-allowed disabled:opacity-50"
                >
                  취소
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
