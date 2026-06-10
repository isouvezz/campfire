'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { MoreVertical, Star, EyeOff, Eye } from 'lucide-react';
import { NotifLevelMenuItems } from '@/components/ui/NotifLevelMenuItems';
import type { NotifLevel } from '@/lib/notification-settings';
import { isNativeMobile, pushBackHandler } from '@/lib/mobile-bridge';

interface ChannelKebabMenuProps {
  isFavorited: boolean;
  isHidden: boolean;
  notifLevel: NotifLevel;
  onToggleFavorite: () => void;
  onHide: () => void;
  onUnhide: () => void;
  onSetNotifLevel: (level: NotifLevel) => void;
}

/**
 * 채널 행 케밥(⋯) — 전 사용자용 개인 액션 메뉴(즐겨찾기/숨김/알림 레벨).
 * 사이드바 행은 아래로 열리는 게 자연스러워 PortalPopover(위 방향) 대신 별도 구현.
 * body 포털 + fixed로 사이드바 overflow 클리핑 회피, 트리거 rect로 위치 계산.
 */
export function ChannelKebabMenu({ isFavorited, isHidden, notifLevel, onToggleFavorite, onHide, onUnhide, onSetNotifLevel }: ChannelKebabMenuProps) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>();

  useLayoutEffect(() => {
    if (!open) return;
    const PANEL_W = 224;
    const compute = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      // 좁은 사이드바/화면에서 왼쪽으로 넘치지 않도록 클램프.
      const right = Math.max(8, Math.min(window.innerWidth - r.right, window.innerWidth - PANEL_W - 8));
      // 아래 공간이 부족하고 위 공간이 더 넓으면 위로 펼친다 — 하단 행에서 메뉴(즐겨찾기+숨김+알림레벨)가 잘리는 문제 방지.
      const panelH = panelRef.current?.offsetHeight ?? 0;
      const spaceBelow = window.innerHeight - r.bottom;
      const openUp = panelH > 0 && spaceBelow < panelH + 8 && r.top > spaceBelow;
      setStyle(openUp
        ? { bottom: window.innerHeight - r.top + 4, right }
        : { top: r.bottom + 4, right });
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

  // 네이티브 안드로이드 백버튼 — 메뉴 열려 있으면 앱 종료/뒤로 대신 닫기.
  useEffect(() => {
    if (!open || !isNativeMobile()) return;
    return pushBackHandler(() => { setOpen(false); return true; });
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
        className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-surface-hover dark:hover:bg-control hover:text-foreground group-hover/ch:opacity-100"
        title="채널 메뉴"
        aria-label="채널 메뉴"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <MoreVertical size={14} />
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div ref={panelRef} className="fixed z-50 w-56 rounded-lg border border-border-strong bg-surface-raised py-1 shadow-xl" style={style} role="menu">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); run(onToggleFavorite); }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-hover-foreground hover:bg-surface-hover"
            >
              <Star size={14} className={isFavorited ? 'fill-yellow-400 text-yellow-400' : ''} />
              {isFavorited ? '즐겨찾기 해제' : '즐겨찾기 등록'}
            </button>
            {isHidden ? (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); run(onUnhide); }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-hover-foreground hover:bg-surface-hover"
              >
                <Eye size={14} /> 숨김 해제
              </button>
            ) : (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); run(onHide); }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-hover-foreground hover:bg-surface-hover"
              >
                <EyeOff size={14} /> 숨기기
              </button>
            )}
            <div className="my-1 border-t border-border-strong" />
            <div className="px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-subtle-foreground">알림</div>
            <NotifLevelMenuItems level={notifLevel} onSelect={(lvl) => run(() => onSetNotifLevel(lvl))} />
          </div>
        </>,
        document.body,
      )}
    </>
  );
}
