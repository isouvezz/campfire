'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Download } from 'lucide-react';
import { isNativeMobile, pushBackHandler } from '@/lib/mobile-bridge';

interface TextPreviewModalProps {
  fileName: string;
  url: string;
  onClose: () => void;
}

export function TextPreviewModal({ fileName, url, onClose }: TextPreviewModalProps) {
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeRef.current?.focus(); }, []);

  useEffect(() => {
    let cancelled = false;
    setContent(null);
    setError(false);
    fetch(`/api/v1/attachments/preview?url=${encodeURIComponent(url)}`)
      .then((res) => {
        if (!res.ok) throw new Error('load failed');
        return res.text();
      })
      .then((text) => { if (!cancelled) setContent(text); })
      .catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [url]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  // 네이티브 안드로이드 백버튼 — 미리보기가 열려 있으면 앱 종료 대신 닫는다(열려 있을 때만 마운트됨).
  useEffect(() => {
    if (!isNativeMobile()) return;
    return pushBackHandler(() => { onClose(); return true; });
  }, [onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center bg-black/70 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-lg bg-[#2c2e35] shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-label={fileName}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#202225] px-4 py-3">
          <span className="truncate text-sm font-medium text-zinc-200">{fileName}</span>
          <div className="flex items-center gap-1">
            <a
              href={url}
              download={fileName}
              onClick={(e) => e.stopPropagation()}
              className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white"
              aria-label="다운로드"
            >
              <Download size={16} />
            </a>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white"
              aria-label="닫기"
            >
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="overflow-auto px-4 py-3">
          {error ? (
            <p className="py-8 text-center text-sm text-zinc-500">불러오지 못했습니다. 다운로드로 확인해 주세요.</p>
          ) : content === null ? (
            <p className="py-8 text-center text-sm text-zinc-500">불러오는 중…</p>
          ) : (
            <pre className="whitespace-pre-wrap break-words text-sm text-zinc-200">{content}</pre>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
