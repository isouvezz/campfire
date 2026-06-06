'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';

interface CreateCategoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** 카테고리 이름으로 생성 실행. 성공/실패 처리는 호출부 책임. */
  onCreate: (name: string) => void;
  isPending?: boolean;
}

/**
 * 카테고리 생성 모달 — 채널 생성/설정 모달과 동일한 셸(포털·ESC·focus trap).
 * 카테고리는 이름만 받으므로 단일 입력.
 */
export function CreateCategoryModal({ isOpen, onClose, onCreate, isPending = false }: CreateCategoryModalProps) {
  const [name, setName] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setName('');
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [isOpen]);

  useEscClose(onClose);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();

  if (!isOpen || typeof document === 'undefined') return null;

  const trimmed = name.trim();
  const canSubmit = !!trimmed && !isPending;
  function submit() {
    if (!canSubmit) return;
    onCreate(trimmed);
  }

  return createPortal(
    <>
      <div className="fixed inset-0 z-50 bg-black/60 animate-fade-in" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div
          ref={focusTrapRef}
          role="dialog"
          aria-modal="true"
          aria-label="카테고리 만들기"
          className="w-full max-w-sm rounded-xl bg-surface shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* 헤더 */}
          <div className="flex items-center justify-between border-b border-border-strong px-5 py-4">
            <h2 className="text-lg font-semibold text-foreground-strong">카테고리 만들기</h2>
            <button onClick={onClose} className="rounded-lg p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong" aria-label="닫기">
              <X size={18} />
            </button>
          </div>

          <div className="px-5 py-4 space-y-4">
            <div>
              <label htmlFor="newCategoryName" className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                카테고리 이름
              </label>
              <input
                ref={inputRef}
                id="newCategoryName"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}
                maxLength={50}
                placeholder="예: 공지, 스터디"
                className="w-full rounded-lg bg-surface-panel px-3 py-2.5 text-sm text-foreground-strong placeholder-faint-foreground focus:outline-none focus:ring-1 focus:ring-orange-500"
              />
            </div>

            <div className="flex justify-end">
              <button
                onClick={submit}
                disabled={!canSubmit}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isPending ? '만드는 중…' : '만들기'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </>,
    document.body,
  );
}
