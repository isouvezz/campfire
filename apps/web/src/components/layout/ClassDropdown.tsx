'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Settings, Check } from 'lucide-react';
import type { ClassRole } from '@campfire/shared';

export interface ClassDropdownClass {
  classId: string;
  className: string;
  role: ClassRole;
}

interface ClassDropdownProps {
  classes: ClassDropdownClass[];
  currentClassId: string | null;
  onSelectClass: (classId: string) => void;
  onOpenSettings: () => void;
  canOpenSettings: boolean;
}

export function ClassDropdown({
  classes, currentClassId, onSelectClass, onOpenSettings, canOpenSettings,
}: ClassDropdownProps) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const current = classes.find((c) => c.classId === currentClassId);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (!wrapperRef.current) return;
      if (!wrapperRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const others = classes.filter((c) => c.classId !== currentClassId);

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-12 w-full items-center justify-between gap-2 border-b border-[#2c2e35] px-3 text-sm font-semibold text-white hover:bg-white/[0.04]"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="truncate">{current?.className ?? '클래스 선택'}</span>
        <ChevronDown
          size={16}
          className={`shrink-0 text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute left-2 right-2 top-[calc(100%+4px)] z-40 overflow-hidden rounded-xl border border-[#3f4147] bg-[#2c2e35] shadow-[0_8px_24px_rgba(0,0,0,0.35)] ring-1 ring-black/20"
        >
          <div className="max-h-80 overflow-y-auto py-1">
            {current && (
              <button
                type="button"
                role="menuitem"
                onClick={() => setOpen(false)}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-white"
              >
                <Check size={14} className="shrink-0 text-orange-400" />
                <span className="truncate">{current.className}</span>
              </button>
            )}

            {others.length > 0 && (
              <>
                <div className="my-1 mx-3 border-t border-[#3a3c43]" />
                <div className="px-3 pt-1 pb-0.5 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  다른 클래스
                </div>
                {others.map((c) => (
                  <button
                    key={c.classId}
                    type="button"
                    role="menuitem"
                    onClick={() => { setOpen(false); onSelectClass(c.classId); }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-zinc-200 hover:bg-white/[0.04]"
                  >
                    <span className="ml-[18px] truncate">{c.className}</span>
                  </button>
                ))}
              </>
            )}
          </div>

          {canOpenSettings && (
            <div className="border-t border-[#3a3c43] py-1">
              <button
                type="button"
                role="menuitem"
                onClick={() => { setOpen(false); onOpenSettings(); }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-zinc-300 hover:bg-white/[0.04]"
              >
                <Settings size={14} className="shrink-0 text-zinc-400" />
                <span>클래스 설정</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
