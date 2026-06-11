'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Trash2, Star, Eye, EyeOff } from 'lucide-react';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useToast } from '@/components/ui/Toast';

interface ChannelSettingsModalProps {
  isOpen: boolean;
  channelId: string;
  channelName: string;
  channelDescription?: string | null;
  channelType: string;
  isPrivate: boolean;
  onClose: () => void;
  onUpdate: (channelId: string, name: string, description?: string | null) => void;
  onDelete: (channelId: string) => void;
  /** 편집·삭제 권한(매니저). false면 이름·주제 읽기전용 + 위험영역 숨김. */
  canEdit?: boolean;
  isFavorited?: boolean;
  isHidden?: boolean;
  onToggleFavorite?: () => void;
  onHide?: () => void;
  onUnhide?: () => void;
  isArchived?: boolean;
  onArchiveToggle?: (channelId: string, archive: boolean) => Promise<void>;
}

export function ChannelSettingsModal({
  isOpen,
  channelId,
  channelName,
  channelDescription,
  channelType,
  isPrivate,
  onClose,
  onUpdate,
  onDelete,
  canEdit = true,
  isFavorited = false,
  isHidden = false,
  onToggleFavorite,
  onHide,
  onUnhide,
  isArchived = false,
  onArchiveToggle,
}: ChannelSettingsModalProps) {
  const { toast } = useToast();
  const [name, setName] = useState(channelName);
  const [description, setDescription] = useState(channelDescription ?? '');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showArchiveConfirm, setShowArchiveConfirm] = useState(false);
  const [archivePending, setArchivePending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setName(channelName);
      setDescription(channelDescription ?? '');
      setShowDeleteConfirm(false);
      setShowArchiveConfirm(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen, channelName, channelDescription]);

  useEscClose(onClose);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();

  if (!isOpen) return null;

  const hasNameChange = name.trim() && name.trim() !== channelName;
  const hasDescChange = description.trim() !== (channelDescription ?? '');
  const hasChanges = hasNameChange || hasDescChange;

  function handleSave() {
    if (hasChanges) {
      onUpdate(channelId, name.trim(), hasDescChange ? (description.trim() || null) : undefined);
    }
    onClose();
  }

  function handleDelete() {
    onDelete(channelId);
    onClose();
  }

  const typeLabel = channelType === 'VOICE' ? '화상' : channelType === 'ANNOUNCEMENT' ? '공지' : channelType === 'LECTURE' ? '강의' : '텍스트';
  // 강의(LECTURE)는 이름변경·토픽·이동·즐겨찾기·숨김은 일반 채널처럼 허용하되, 아카이브·삭제만 막는다(서버도 동일).
  const isLecture = channelType === 'LECTURE';

  if (typeof document === 'undefined') return null;
  return createPortal(
    <>
      <div className="fixed inset-0 z-50 bg-black/60 animate-fade-in" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div ref={focusTrapRef} role="dialog" aria-modal="true" aria-label={canEdit ? '채널 설정' : '채널 정보'} className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl bg-surface shadow-2xl" onClick={(e) => e.stopPropagation()}>
          {/* 헤더 */}
          <div className="flex items-center justify-between border-b border-border-strong px-5 py-4">
            <h2 className="text-lg font-semibold text-foreground-strong">{canEdit ? '채널 설정' : '채널 정보'}</h2>
            <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong" aria-label="닫기">
              <X size={18} />
            </button>
          </div>

          <div className="px-5 py-4 space-y-5">
            {/* 채널 정보 */}
            <div className="flex items-center gap-3 rounded-lg bg-surface-panel px-4 py-3">
              <div className="text-xs text-subtle-foreground">
                <div>유형: <span className="text-hover-foreground">{typeLabel}</span></div>
                {isPrivate && <div className="mt-0.5">공개: <span className="text-orange-600 dark:text-orange-400">비공개</span></div>}
              </div>
            </div>

            {/* 개인 설정 — 즐겨찾기/숨김은 TEXT·ANNOUNCEMENT·LECTURE(강의 채팅)에서 지원 (VOICE/DM은 미지원) */}
            {(channelType === 'TEXT' || channelType === 'ANNOUNCEMENT' || channelType === 'LECTURE') && (
            <div className="flex gap-2">
              {onToggleFavorite && (
                <button
                  type="button"
                  onClick={onToggleFavorite}
                  className="flex items-center gap-1.5 rounded-lg border border-control px-3 py-2 text-sm text-hover-foreground hover:bg-control"
                >
                  <Star size={14} className={isFavorited ? 'fill-yellow-400 text-yellow-400' : ''} />
                  {isFavorited ? '즐겨찾기 해제' : '즐겨찾기'}
                </button>
              )}
              {isHidden ? (
                onUnhide && (
                  <button type="button" onClick={onUnhide} className="flex items-center gap-1.5 rounded-lg border border-control px-3 py-2 text-sm text-hover-foreground hover:bg-control">
                    <Eye size={14} /> 숨김 해제
                  </button>
                )
              ) : (
                onHide && (
                  <button type="button" onClick={onHide} className="flex items-center gap-1.5 rounded-lg border border-control px-3 py-2 text-sm text-hover-foreground hover:bg-control">
                    <EyeOff size={14} /> 숨기기
                  </button>
                )
              )}
            </div>
            )}

            {/* 채널명 변경 */}
            <div>
              <label htmlFor="channelNameEdit" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                채널 이름
              </label>
              <input
                ref={inputRef}
                id="channelNameEdit"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { if (!name.trim() || !hasChanges) return; handleSave(); } }}
                maxLength={50}
                disabled={!canEdit}
                className="w-full rounded-lg bg-surface-panel px-3 py-2.5 text-sm text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 focus:ring-orange-500 disabled:opacity-70 disabled:cursor-not-allowed"
              />
            </div>

            {/* 채널 토픽 */}
            <div>
              <label htmlFor="channelDescEdit" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                채널 토픽
              </label>
              <input
                id="channelDescEdit"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { if (!name.trim() || !hasChanges) return; handleSave(); } }}
                maxLength={200}
                placeholder="이 채널의 주제를 설명하세요"
                disabled={!canEdit}
                className="w-full rounded-lg bg-surface-panel px-3 py-2.5 text-sm text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 focus:ring-orange-500 disabled:opacity-70 disabled:cursor-not-allowed"
              />
              <p className="mt-1 text-[10px] text-faint-foreground">{description.length}/200</p>
            </div>

            {/* 저장 */}
            {canEdit && (
              <div className="flex justify-end">
                <button
                  onClick={handleSave}
                  disabled={!name.trim() || !hasChanges}
                  className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  변경사항 저장
                </button>
              </div>
            )}

            {canEdit && channelType === 'ANNOUNCEMENT' && (
              <div className="rounded-lg border border-amber-500/20 bg-amber-50 p-3 text-xs text-amber-700 dark:bg-amber-500/5 dark:text-amber-300/80">
                📢 공지 채널은 매니저만 메시지를 작성할 수 있습니다.
              </div>
            )}

            {/* 비활성화/활성화 — 매니저만. LECTURE(강의 채팅)는 아카이브 불가(아카이브 시 사이드바에서 재은닉되는 자가봉인 방지) */}
            {canEdit && onArchiveToggle && !isLecture && (
              <div className="border-t border-control pt-4">
                <h3 className="text-sm font-medium text-muted-foreground">채널 비활성화</h3>
                <p className="mt-1 text-xs text-subtle-foreground">
                  {isArchived
                    ? '채널을 다시 활성화하면 사이드바에 복원됩니다.'
                    : '비활성화하면 사이드바에서 숨겨집니다. 설정 > 채널에서 다시 활성화할 수 있습니다.'}
                </p>
                <button
                  disabled={archivePending}
                  onClick={() => setShowArchiveConfirm(true)}
                  className="mt-3 flex items-center gap-1.5 rounded-lg border border-control px-4 py-2 text-sm text-hover-foreground hover:bg-control disabled:opacity-50"
                >
                  {isArchived ? '채널 활성화' : '채널 비활성화'}
                </button>
              </div>
            )}

            {/* 삭제는 DM·LECTURE 외 모든 채널(텍스트·화상·공지)에서 관리권한자가 가능 — API와 일관.
                LECTURE(강의 채팅)는 시스템 채널이라 삭제 불가. */}
            {canEdit && channelType !== 'LECTURE' && (
              <div className="border-t border-control pt-4">
                <h3 className="text-sm font-medium text-red-600 dark:text-red-400">위험 영역</h3>
                <p className="mt-1 text-xs text-subtle-foreground">
                  채널을 삭제하면 모든 메시지와 데이터가 영구적으로 삭제됩니다.
                </p>
                {!showDeleteConfirm ? (
                  <button
                    onClick={() => setShowDeleteConfirm(true)}
                    className="mt-3 flex items-center gap-1.5 rounded-lg border border-red-600/30 px-4 py-2 text-sm text-red-600 hover:bg-red-600/10 dark:text-red-400"
                  >
                    <Trash2 size={14} />
                    <span>채널 삭제</span>
                  </button>
                ) : (
                  <div className="mt-3 flex items-center gap-2">
                    <span className="text-xs text-red-600 dark:text-red-400">정말 삭제하시겠습니까?</span>
                    <button
                      onClick={handleDelete}
                      className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500"
                    >
                      삭제
                    </button>
                    <button
                      onClick={() => setShowDeleteConfirm(false)}
                      className="rounded-lg px-3 py-1.5 text-xs text-muted-foreground hover:text-foreground-strong"
                    >
                      취소
                    </button>
                  </div>
                )}
              </div>
            )}

            {showArchiveConfirm && onArchiveToggle && (
              <ConfirmDialog
                message={isArchived
                  ? `'${channelName}' 채널을 활성화하시겠습니까? 사이드바에 다시 표시됩니다.`
                  : `'${channelName}' 채널을 비활성화하면 사이드바에서 숨겨집니다. 설정 > 채널에서 다시 활성화할 수 있습니다.`}
                confirmLabel={isArchived ? '활성화' : '비활성화'}
                onConfirm={async () => {
                  setShowArchiveConfirm(false);
                  setArchivePending(true);
                  try {
                    await onArchiveToggle(channelId, !isArchived);
                    onClose();
                  } catch (err) {
                    const msg = err instanceof Error ? err.message : '처리 중 오류가 발생했습니다.';
                    toast(msg, 'error');
                  } finally {
                    setArchivePending(false);
                  }
                }}
                onCancel={() => setShowArchiveConfirm(false)}
              />
            )}
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}
