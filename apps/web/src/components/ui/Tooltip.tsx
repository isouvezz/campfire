'use client';

import { useRef, useState, type ReactNode } from 'react';

interface Props {
  text: string;
  children: ReactNode;
  /** 표시 지연 — 기본 200ms */
  delayMs?: number;
  /** 표시 위치 — 기본 'bottom'(하단). 스크롤 컨테이너 하단 요소(예: 메시지 반응 칩)는 'top'으로 잘림 방지. */
  placement?: 'top' | 'bottom';
}

/**
 * 가벼운 가이드 툴팁 — hover 시 hover delay 후 표시(기본 하단).
 * native `title`보다 디자인 통일 + 200ms delay로 short hover 시 깜빡임 방지.
 */
export function Tooltip({ text, children, delayMs = 200, placement = 'bottom' }: Props) {
  const [shown, setShown] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onEnter = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setShown(true), delayMs);
  };

  const onLeave = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setShown(false);
  };

  return (
    <span
      className="relative inline-flex"
      onMouseEnter={onEnter}
      onMouseLeave={onLeave}
    >
      {children}
      {shown && (
        <span
          role="tooltip"
          className={`pointer-events-none absolute left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded bg-modal px-2 py-1 text-[11px] text-foreground-bright shadow-lg ring-1 ring-control ${
            placement === 'top' ? 'bottom-full mb-1' : 'top-full mt-1'
          }`}
        >
          {text}
        </span>
      )}
    </span>
  );
}
