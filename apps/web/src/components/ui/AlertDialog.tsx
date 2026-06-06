'use client';

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/**
 * 단일 확인 버튼 알림 다이얼로그(title + message). window.alert() 대체용.
 * 확인/Escape/backdrop 모두 onConfirm으로 닫는다. portal + z-[200]로 PiP 등 위에 항상 표시.
 */
export function AlertDialog({
  title,
  message,
  onConfirm,
  confirmLabel = '확인',
}: {
  title: string;
  message: string;
  onConfirm: () => void;
  confirmLabel?: string;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { confirmRef.current?.focus(); }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onConfirm(); };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onConfirm]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/60 p-4"
      onClick={onConfirm}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="alert-dialog-title"
        aria-describedby="alert-dialog-msg"
        className="w-full max-w-sm rounded-lg bg-modal p-6 text-foreground-bright shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="alert-dialog-title" className="text-base font-semibold text-foreground-strong">{title}</h2>
        <p id="alert-dialog-msg" className="mt-2 text-sm leading-relaxed text-muted-foreground">{message}</p>
        <div className="mt-5 flex justify-end">
          <button
            ref={confirmRef}
            type="button"
            onClick={onConfirm}
            className="rounded-md bg-orange-600 px-4 py-1.5 text-sm font-medium text-white hover:bg-orange-500"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
