'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  text: string;
  children: ReactNode;
  /** 표시 지연 — 기본 200ms */
  delayMs?: number;
  /** 표시 위치 — 기본 'bottom'(하단). 스크롤 컨테이너 하단 요소(예: 메시지 반응 칩)는 'top'으로 잘림 방지. */
  placement?: 'top' | 'bottom';
}

const VIEWPORT_MARGIN = 8;

/**
 * 가벼운 가이드 툴팁 — hover delay 후 표시(기본 하단).
 * body로 portal + position:fixed + 뷰포트 가로 클램프 → 사이드바/컨테이너에 가리거나 잘리지 않는다.
 * 긴 텍스트는 max-width 안에서 줄바꿈(반응한 사람 전원 이름 등).
 */
export function Tooltip({ text, children, delayMs = 200, placement = 'bottom' }: Props) {
  const [shown, setShown] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onEnter = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setShown(true), delayMs);
  };

  const onLeave = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setShown(false);
    setPos(null);
  };

  // 표시 후 트리거·툴팁 크기를 측정해 뷰포트 안으로 클램프(가로 우선 — 사이드바 가림 방지).
  useLayoutEffect(() => {
    if (!shown) return;
    const trig = triggerRef.current?.getBoundingClientRect();
    const tip = tipRef.current?.getBoundingClientRect();
    if (!trig || !tip) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = trig.left + trig.width / 2 - tip.width / 2;
    left = Math.max(VIEWPORT_MARGIN, Math.min(left, vw - tip.width - VIEWPORT_MARGIN));
    let top = placement === 'top' ? trig.top - tip.height - 6 : trig.bottom + 6;
    top = Math.max(VIEWPORT_MARGIN, Math.min(top, vh - tip.height - VIEWPORT_MARGIN));
    setPos({ top, left });
  }, [shown, text, placement]);

  return (
    <span ref={triggerRef} className="inline-flex" onMouseEnter={onEnter} onMouseLeave={onLeave}>
      {children}
      {shown && typeof document !== 'undefined' && createPortal(
        <div
          ref={tipRef}
          role="tooltip"
          style={{
            position: 'fixed',
            top: pos?.top ?? -9999,
            left: pos?.left ?? -9999,
            visibility: pos ? 'visible' : 'hidden',
          }}
          className="pointer-events-none z-[120] max-w-[280px] whitespace-normal break-words rounded bg-modal px-2 py-1 text-[11px] leading-snug text-foreground-bright shadow-lg ring-1 ring-control"
        >
          {text}
        </div>,
        document.body,
      )}
    </span>
  );
}
