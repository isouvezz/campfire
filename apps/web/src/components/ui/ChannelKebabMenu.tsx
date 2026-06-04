'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical, Star, EyeOff, Eye } from 'lucide-react';

interface ChannelKebabMenuProps {
  isFavorited: boolean;
  isHidden: boolean;
  onToggleFavorite: () => void;
  onHide: () => void;
  onUnhide: () => void;
}

/**
 * 채널 행 케밥(⋯) — 전 사용자용 개인 액션 메뉴(즐겨찾기/숨김).
 * 사이드바 행은 아래로 열리는 게 자연스러워 PortalPopover(위 방향) 대신 별도 구현.
 * body 포털 + fixed로 사이드바 overflow 클리핑 회피, 트리거 rect로 위치 계산.
 */
export function ChannelKebabMenu({ isFavorited, isHidden, onToggleFavorite, onHide, onUnhide }: ChannelKebabMenuProps) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const [style, setStyle] = useState<CSSProperties>();

  useLayoutEffect(() => {
    if (!open) return;
    const compute = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      setStyle({ top: r.bottom + 4, right: window.innerWidth - r.right });
    };
    compute();
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  function run(fn: () => void) {
    setOpen(false);
    fn();
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 opacity-0 transition-opacity hover:bg-zinc-700 hover:text-zinc-100 group-hover/ch:opacity-100"
        title="채널 메뉴"
        aria-label="채널 메뉴"
      >
        <MoreVertical size={14} />
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="fixed z-50 min-w-[140px] rounded-lg border border-[#202225] bg-[#2b2d31] py-1 shadow-xl" style={style}>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); run(onToggleFavorite); }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-zinc-300 hover:bg-[#35373c]"
            >
              <Star size={14} className={isFavorited ? 'fill-yellow-400 text-yellow-400' : ''} />
              {isFavorited ? '즐겨찾기 해제' : '즐겨찾기 등록'}
            </button>
            {isHidden ? (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); run(onUnhide); }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-zinc-300 hover:bg-[#35373c]"
              >
                <Eye size={14} /> 숨김 해제
              </button>
            ) : (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); run(onHide); }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-zinc-300 hover:bg-[#35373c]"
              >
                <EyeOff size={14} /> 숨기기
              </button>
            )}
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
