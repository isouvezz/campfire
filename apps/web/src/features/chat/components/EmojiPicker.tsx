'use client';

import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Smile } from 'lucide-react';

const Picker = lazy(() => import('@emoji-mart/react').then((mod) => ({ default: mod.default })));

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
}

// emoji-mart 기본 picker 대략 크기 — 뷰포트 clamp 계산용(정확치 않아도 화면 밖으로 안 나가게만).
const PICKER_W = 352;
const PICKER_H = 435;
const GAP = 6;

export function EmojiPickerButton({ onSelect }: EmojiPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const close = () => {
    setIsOpen(false);
    buttonRef.current?.focus();
  };

  // 버튼 위치 기준으로 뷰포트 안에 들어오게 fixed 좌표 계산(위 공간 있으면 위, 아니면 아래; 가로 clamp).
  useLayoutEffect(() => {
    if (!isOpen) return;
    const compute = () => {
      const btn = buttonRef.current?.getBoundingClientRect();
      if (!btn) return;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const top = btn.top >= PICKER_H + GAP
        ? btn.top - PICKER_H - GAP            // 위에 공간 충분 → 위로
        : Math.min(btn.bottom + GAP, vh - PICKER_H - GAP); // 아니면 아래(넘치면 위로 당김)
      const left = Math.max(GAP, Math.min(btn.right - PICKER_W, vw - PICKER_W - GAP));
      setPos({ top: Math.max(GAP, top), left });
    };
    compute();
    window.addEventListener('resize', compute);
    window.addEventListener('scroll', compute, true);
    return () => {
      window.removeEventListener('resize', compute);
      window.removeEventListener('scroll', compute, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [isOpen]);

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        onClick={() => setIsOpen((v) => !v)}
        className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-700 hover:text-white transition-colors"
        title="반응 추가"
        aria-label="반응 추가"
      >
        <Smile size={14} />
      </button>

      {isOpen && pos && createPortal(
        <>
          {/* 바깥 클릭 시 닫기 */}
          <div className="fixed inset-0 z-[200]" onClick={close} />
          <div className="fixed z-[201]" style={{ top: pos.top, left: pos.left }}>
            <Suspense fallback={<div className="rounded bg-zinc-800 p-4 text-xs text-zinc-500">로딩...</div>}>
              <Picker
                onEmojiSelect={(emoji: { native: string }) => {
                  onSelect(emoji.native);
                  setIsOpen(false);
                }}
                theme="dark"
                previewPosition="none"
                skinTonePosition="none"
                set="native"
              />
            </Suspense>
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}
