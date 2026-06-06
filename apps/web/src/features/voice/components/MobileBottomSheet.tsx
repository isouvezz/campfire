'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { isNativeMobile, pushBackHandler } from '@/lib/mobile-bridge';

interface MobileBottomSheetProps {
  open: boolean;
  onClose: () => void;
  /** aria-label + 헤더 타이틀. */
  title: string;
  /** 시트 높이 Tailwind 클래스. 기본 70vh. */
  heightClass?: string;
  children: ReactNode;
}

/**
 * 모바일 전용 바텀시트(md:hidden). backdrop·role=dialog·Escape·Android 백버튼·바디 스크롤락 포함.
 * 화상 프리조인/카메라 그리드 시트가 공유한다.
 */
export function MobileBottomSheet({ open, onClose, title, heightClass = 'h-[70vh]', children }: MobileBottomSheetProps) {
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const prevFocused = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => { prevFocused?.focus?.(); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [open]);

  useEffect(() => {
    if (!open || !isNativeMobile()) return;
    return pushBackHandler(() => { onClose(); return true; });
  }, [open, onClose]);

  if (!open) return null;
  return (
    <>
      <div className="fixed inset-0 z-[80] bg-black/50 md:hidden" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`fixed inset-x-0 bottom-0 z-[81] ${heightClass} rounded-t-2xl border-t border-border bg-surface dark:border-border-strong dark:bg-code-bg pb-[env(safe-area-inset-bottom)] md:hidden`}
      >
        <div className="flex h-10 items-center justify-between px-4">
          <span className="text-xs text-muted-foreground">{title}</span>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="닫기" className="-m-2 p-2"><X size={18} className="text-muted-foreground" /></button>
        </div>
        <div className="h-[calc(100%-2.5rem)] overflow-y-auto">{children}</div>
      </div>
    </>
  );
}
