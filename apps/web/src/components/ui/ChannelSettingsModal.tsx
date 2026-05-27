'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Trash2 } from 'lucide-react';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';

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
}: ChannelSettingsModalProps) {
  const [name, setName] = useState(channelName);
  const [description, setDescription] = useState(channelDescription ?? '');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setName(channelName);
      setDescription(channelDescription ?? '');
      setShowDeleteConfirm(false);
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

  const typeLabel = channelType === 'VOICE' ? '음성' : channelType === 'ANNOUNCEMENT' ? '공지' : '텍스트';

  if (typeof document === 'undefined') return null;
  return createPortal(
    <>
      <div className="fixed inset-0 z-50 bg-black/60 animate-fade-in" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div ref={focusTrapRef} role="dialog" aria-modal="true" aria-label="채널 설정" className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-xl bg-[#313338] shadow-2xl" onClick={(e) => e.stopPropagation()}>
          {/* 헤더 */}
          <div className="flex items-center justify-between border-b border-[#202225] px-5 py-4">
            <h2 className="text-lg font-semibold text-white">채널 설정</h2>
            <button onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-700 hover:text-white" aria-label="닫기">
              <X size={18} />
            </button>
          </div>

          <div className="px-5 py-4 space-y-5">
            {/* 채널 정보 */}
            <div className="flex items-center gap-3 rounded-lg bg-[#2c2e35] px-4 py-3">
              <div className="text-xs text-zinc-500">
                <div>유형: <span className="text-zinc-300">{typeLabel}</span></div>
                {isPrivate && <div className="mt-0.5">공개: <span className="text-orange-400">비공개</span></div>}
              </div>
            </div>

            {/* 채널명 변경 */}
            <div>
              <label htmlFor="channelNameEdit" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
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
                className="w-full rounded-lg bg-[#2c2e35] px-3 py-2.5 text-sm text-white placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-orange-500"
              />
            </div>

            {/* 채널 토픽 */}
            <div>
              <label htmlFor="channelDescEdit" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-zinc-400">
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
                className="w-full rounded-lg bg-[#2c2e35] px-3 py-2.5 text-sm text-white placeholder-zinc-600 focus:outline-none focus:ring-1 focus:ring-orange-500"
              />
              <p className="mt-1 text-[10px] text-zinc-600">{description.length}/200</p>
            </div>

            {/* 저장 */}
            <div className="flex justify-end">
              <button
                onClick={handleSave}
                disabled={!name.trim() || !hasChanges}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                변경사항 저장
              </button>
            </div>

            {channelType === 'ANNOUNCEMENT' ? (
              <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3 text-xs text-amber-300/80">
                📢 공지 채널은 클래스마다 1개씩 자동 생성되며 삭제할 수 없습니다.
              </div>
            ) : (
              <div className="border-t border-zinc-700 pt-4">
                <h3 className="text-sm font-medium text-red-400">위험 영역</h3>
                <p className="mt-1 text-xs text-zinc-500">
                  채널을 삭제하면 모든 메시지와 데이터가 영구적으로 삭제됩니다.
                </p>
                {!showDeleteConfirm ? (
                  <button
                    onClick={() => setShowDeleteConfirm(true)}
                    className="mt-3 flex items-center gap-1.5 rounded-lg border border-red-600/30 px-4 py-2 text-sm text-red-400 hover:bg-red-600/10"
                  >
                    <Trash2 size={14} />
                    <span>채널 삭제</span>
                  </button>
                ) : (
                  <div className="mt-3 flex items-center gap-2">
                    <span className="text-xs text-red-400">정말 삭제하시겠습니까?</span>
                    <button
                      onClick={handleDelete}
                      className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500"
                    >
                      삭제
                    </button>
                    <button
                      onClick={() => setShowDeleteConfirm(false)}
                      className="rounded-lg px-3 py-1.5 text-xs text-zinc-400 hover:text-white"
                    >
                      취소
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}
