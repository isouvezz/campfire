'use client';

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/**
 * 공통 확인 다이얼로그 — window.confirm() 대체용. 단순 confirm/cancel만 필요한 곳에서 사용.
 * portal로 body에 렌더 + z-[200]이라 PiP(z-[45]) 등 스태킹 컨텍스트 위에 항상 표시된다.
 */
export function ConfirmDialog({
  message,
  onConfirm,
  onCancel,
  confirmLabel = '확인',
  cancelLabel = '취소',
}: {
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  confirmLabel?: string;
  cancelLabel?: string;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);

  // 열릴 때 확인 버튼으로 포커스 이동
  useEffect(() => {
    confirmRef.current?.focus();
  }, []);

  // Escape 키로 닫기
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onCancel]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-msg"
        className="w-full max-w-sm rounded-lg bg-modal p-6 text-foreground-bright shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <p id="confirm-dialog-msg" className="text-sm leading-relaxed">{message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded px-3 py-1.5 text-sm text-muted-foreground hover:bg-hover hover:text-foreground-bright"
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={onConfirm}
            className="rounded bg-red-600 px-3 py-1.5 text-sm font-medium text-foreground-strong hover:bg-red-500"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
