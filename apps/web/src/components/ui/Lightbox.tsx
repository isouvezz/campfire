'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { X, Download, ZoomIn, ZoomOut, RotateCw } from 'lucide-react';
import { isNativeMobile, pushBackHandler } from '@/lib/mobile-bridge';

interface LightboxProps {
  src: string;
  alt: string;
  onClose: () => void;
}

export function Lightbox({ src, alt, onClose }: LightboxProps) {
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);
  const imgRef = useRef<HTMLImageElement>(null);

  const handleZoomIn = useCallback(() => setScale((s) => Math.min(s + 0.5, 5)), []);
  const handleZoomOut = useCallback(() => setScale((s) => Math.max(s - 0.5, 0.5)), []);
  const handleRotate = useCallback(() => setRotation((r) => (r + 90) % 360), []);
  const handleReset = useCallback(() => { setScale(1); setRotation(0); }, []);

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
      if (e.key === '+' || e.key === '=') handleZoomIn();
      if (e.key === '-') handleZoomOut();
      if (e.key === 'r') handleRotate();
      if (e.key === '0') handleReset();
    }
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose, handleZoomIn, handleZoomOut, handleRotate, handleReset]);

  // 네이티브 안드로이드 백버튼 — 라이트박스가 열려 있으면 앱 종료 대신 닫는다(열려 있을 때만 마운트됨).
  useEffect(() => {
    if (!isNativeMobile()) return;
    return pushBackHandler(() => { onClose(); return true; });
  }, [onClose]);

  // 마우스 휠 줌
  useEffect(() => {
    function handleWheel(e: WheelEvent) {
      e.preventDefault();
      setScale((s) => {
        const next = s + (e.deltaY < 0 ? 0.25 : -0.25);
        return Math.max(0.5, Math.min(5, next));
      });
    }
    const el = imgRef.current;
    if (el) el.addEventListener('wheel', handleWheel, { passive: false });
    return () => { if (el) el.removeEventListener('wheel', handleWheel); };
  }, []);

  return (
    <div className="fixed inset-0 z-[200] flex flex-col items-center justify-center bg-black/95 animate-fade-in" role="dialog" aria-modal="true" aria-label="이미지 보기" onClick={onClose}>
      {/* 상단 바 — z-20으로 이미지(확대 시 오버플로) 위에 고정해 컨트롤 클릭 보장 */}
      <div className="absolute left-0 right-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/70 to-transparent px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3" onClick={(e) => e.stopPropagation()}>
        <span className="truncate text-sm text-zinc-300 max-w-[50vw]">{alt}</span>
        <div className="flex items-center gap-1">
          <button
            onClick={handleZoomOut}
            className="rounded-lg p-2 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="축소"
          >
            <ZoomOut size={18} />
          </button>
          <span className="min-w-[3rem] text-center text-xs text-zinc-500">{Math.round(scale * 100)}%</span>
          <button
            onClick={handleZoomIn}
            className="rounded-lg p-2 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="확대"
          >
            <ZoomIn size={18} />
          </button>
          <button
            onClick={handleRotate}
            className="rounded-lg p-2 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="회전"
          >
            <RotateCw size={18} />
          </button>
          <div className="mx-1 h-4 w-px bg-zinc-700" />
          <a
            href={src}
            download={alt}
            onClick={(e) => e.stopPropagation()}
            className="rounded-lg p-2 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="다운로드"
          >
            <Download size={18} />
          </a>
          <button
            className="rounded-lg p-2 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
            onClick={onClose}
            aria-label="닫기"
          >
            <X size={18} />
          </button>
        </div>
      </div>

      {/* 이미지 */}
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        className="relative z-0 max-h-[85vh] max-w-[90vw] rounded-lg object-contain transition-transform duration-200"
        style={{ transform: `scale(${scale}) rotate(${rotation}deg)` }}
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={handleReset}
      />

      {/* 단축키 힌트 */}
      <div className="absolute bottom-4 left-1/2 z-20 -translate-x-1/2 flex items-center gap-3 rounded-lg bg-white/10 px-4 py-2 text-[10px] text-zinc-400" onClick={(e) => e.stopPropagation()}>
        <span>+/- 줌</span>
        <span>R 회전</span>
        <span>0 리셋</span>
        <span>ESC 닫기</span>
        <span>더블클릭 리셋</span>
      </div>
    </div>
  );
}
