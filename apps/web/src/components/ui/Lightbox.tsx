'use client';

import { useEffect } from 'react';
import { X, Download } from 'lucide-react';

interface LightboxProps {
  src: string;
  alt: string;
  onClose: () => void;
}

export function Lightbox({ src, alt, onClose }: LightboxProps) {
  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-black/95 animate-fade-in" onClick={onClose}>
      {/* 상단 바 */}
      <div className="absolute left-0 right-0 top-0 flex items-center justify-between px-4 py-3">
        <span className="truncate text-sm text-zinc-400 max-w-[50vw]">{alt}</span>
        <div className="flex items-center gap-2">
          <a
            href={src}
            download={alt}
            onClick={(e) => e.stopPropagation()}
            className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
            aria-label="다운로드"
          >
            <Download size={18} />
          </a>
          <button
            className="rounded-lg p-2 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-white"
            onClick={onClose}
            aria-label="닫기"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* 이미지 */}
      <img
        src={src}
        alt={alt}
        className="max-h-[85vh] max-w-[90vw] rounded-lg object-contain"
        onClick={(e) => e.stopPropagation()}
      />
    </div>
  );
}
