'use client';

import { useState, useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useEscClose } from '@/hooks/useEscClose';
import { useFocusTrap } from '@/hooks/useFocusTrap';

interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText?: string;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  danger?: boolean;
  requireInput?: string;
}

export function ConfirmDialog({
  isOpen,
  title,
  message,
  confirmText = '확인',
  confirmDisabled = false,
  onConfirm,
  onCancel,
  danger = false,
  requireInput,
}: ConfirmDialogProps) {
  const [inputValue, setInputValue] = useState('');

  useEffect(() => {
    if (!isOpen) setInputValue('');
  }, [isOpen]);

  useEscClose(onCancel);
  const focusTrapRef = useFocusTrap<HTMLDivElement>();

  if (!isOpen) return null;

  const canConfirm = (requireInput ? inputValue === requireInput : true) && !confirmDisabled;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center">
      <div className="absolute inset-0 bg-black/60" onClick={onCancel} />
      <div ref={focusTrapRef} role="dialog" aria-modal="true" className="relative w-full max-w-md rounded-xl border border-zinc-800 bg-[#2c2e35] p-6 shadow-2xl">
        <button onClick={onCancel} className="absolute right-4 top-4 text-zinc-500 hover:text-zinc-300">
          <X size={18} />
        </button>

        <div className="flex items-start gap-3">
          {danger && (
            <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-red-500/10">
              <AlertTriangle size={20} className="text-red-400" />
            </div>
          )}
          <div className="flex-1">
            <h3 className="text-lg font-semibold text-white">{title}</h3>
            <p className="mt-2 text-sm text-zinc-400">{message}</p>

            {requireInput && (
              <div className="mt-4">
                <p className="mb-2 text-xs text-zinc-500">
                  확인하려면 <span className="font-mono font-bold text-zinc-300">{requireInput}</span>을(를) 입력하세요
                </p>
                <input
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  className="w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-white placeholder-zinc-600 focus:border-zinc-500 focus:outline-none"
                  placeholder={requireInput}
                />
              </div>
            )}

            <div className="mt-6 flex justify-end gap-2">
              <button
                onClick={onCancel}
                className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300 transition-colors hover:bg-zinc-700"
              >
                취소
              </button>
              <button
                onClick={onConfirm}
                disabled={!canConfirm}
                className={`rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                  danger
                    ? 'bg-red-600 hover:bg-red-500'
                    : 'bg-orange-600 hover:bg-orange-500'
                }`}
              >
                {confirmText}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
