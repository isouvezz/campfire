'use client';

import { lazy, Suspense, useState } from 'react';
import { Smile } from 'lucide-react';

const Picker = lazy(() => import('@emoji-mart/react').then((mod) => ({ default: mod.default })));

interface EmojiPickerProps {
  onSelect: (emoji: string) => void;
}

export function EmojiPickerButton({ onSelect }: EmojiPickerProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="relative">
      <button
        onClick={() => setIsOpen((v) => !v)}
        className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-700 hover:text-white transition-colors"
        title="반응 추가"
        aria-label="반응 추가"
      >
        <Smile size={14} />
      </button>

      {isOpen && (
        <>
          {/* 바깥 클릭 시 닫기 */}
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
          <div className="absolute bottom-8 right-0 z-50">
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
        </>
      )}
    </div>
  );
}
