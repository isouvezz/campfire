'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Settings } from 'lucide-react';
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
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  return (
    <div ref={wrapperRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex h-12 w-full items-center justify-between gap-2 border-b border-[#2c2e35] px-3 text-sm font-medium text-white hover:bg-white/[0.03]"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span className="truncate">{current?.className ?? '클래스 선택'}</span>
        <ChevronDown size={14} className={open ? 'rotate-180 transition-transform' : 'transition-transform'} />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-lg border border-[#3a3c43] bg-[#2c2e35] py-1 shadow-lg"
        >
          {classes.filter((c) => c.classId !== currentClassId).map((c) => (
            <button
              key={c.classId}
              type="button"
              role="menuitem"
              onClick={() => { setOpen(false); onSelectClass(c.classId); }}
              className="block w-full truncate px-3 py-2 text-left text-sm text-zinc-200 hover:bg-white/[0.04]"
            >
              {c.className}
            </button>
          ))}
          {classes.length > 1 && canOpenSettings && (
            <div className="my-1 border-t border-[#3a3c43]" />
          )}
          {canOpenSettings && (
            <button
              type="button"
              role="menuitem"
              onClick={() => { setOpen(false); onOpenSettings(); }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-zinc-300 hover:bg-white/[0.04]"
            >
              <Settings size={14} />
              <span>⚙ 클래스 설정</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
