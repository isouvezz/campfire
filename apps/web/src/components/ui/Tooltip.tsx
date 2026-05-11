'use client';

import { useRef, useState, type ReactNode } from 'react';

interface Props {
  text: string;
  children: ReactNode;
  /** 표시 지연 — 기본 200ms */
  delayMs?: number;
}

/**
 * 가벼운 가이드 툴팁 — hover 시 hover delay 후 하단 표시.
 * native `title`보다 디자인 통일 + 200ms delay로 short hover 시 깜빡임 방지.
 */
export function Tooltip({ text, children, delayMs = 200 }: Props) {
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
          className="pointer-events-none absolute top-full left-1/2 z-50 mt-1 -translate-x-1/2 whitespace-nowrap rounded bg-zinc-900 px-2 py-1 text-[11px] text-zinc-200 shadow-lg ring-1 ring-zinc-700"
        >
          {text}
        </span>
      )}
    </span>
  );
}
