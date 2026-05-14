'use client';
import { useCallback, useRef } from 'react';
import type { TouchEvent } from 'react';

interface Props {
  onInput: (dx: number, dy: number) => void;
}

/**
 * 모바일 터치 이동 DPad (spec §8.8).
 * 터치 위치를 중앙 기준 -1~1 벡터로 변환하여 onInput 콜백에 전달.
 * 터치 해제 시 (0, 0) 전달.
 */
export function LoungeDPad({ onInput }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);

  const calculateInput = useCallback((e: TouchEvent): { dx: number; dy: number } => {
    if (!containerRef.current || !e.touches[0]) return { dx: 0, dy: 0 };
    const rect = containerRef.current.getBoundingClientRect();
    // pad by 10px on each side for easier max input; clamp to -1..1; invert y
    const dx = Math.max(-1, Math.min(1,
      (2 * (e.touches[0].clientX - rect.left - 10)) / (rect.width - 20) - 1,
    ));
    const dy = Math.max(-1, Math.min(1,
      (2 * (e.touches[0].clientY - rect.top - 10)) / (rect.height - 20) - 1,
    )) * -1;
    return { dx, dy };
  }, []);

  const onTouchStart = useCallback((e: TouchEvent) => {
    const { dx, dy } = calculateInput(e);
    onInput(dx, dy);
  }, [calculateInput, onInput]);

  const onTouchMove = useCallback((e: TouchEvent) => {
    const { dx, dy } = calculateInput(e);
    onInput(dx, dy);
  }, [calculateInput, onInput]);

  const onTouchEnd = useCallback(() => {
    onInput(0, 0);
  }, [onInput]);

  return (
    <div
      ref={containerRef}
      className="relative h-24 w-24 select-none touch-none"
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      aria-label="이동 조이스틱"
      role="region"
    >
      {/* Outer ring */}
      <div className="absolute inset-0 rounded-full border-2 border-white/20 bg-white/10" />
      {/* Center dot */}
      <div className="absolute left-1/2 top-1/2 h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/30" />
      {/* Directional arrows */}
      <span className="absolute left-1/2 top-1 -translate-x-1/2 text-[10px] text-white/50">▲</span>
      <span className="absolute bottom-1 left-1/2 -translate-x-1/2 text-[10px] text-white/50">▼</span>
      <span className="absolute left-1 top-1/2 -translate-y-1/2 text-[10px] text-white/50">◀</span>
      <span className="absolute right-1 top-1/2 -translate-y-1/2 text-[10px] text-white/50">▶</span>
    </div>
  );
}
