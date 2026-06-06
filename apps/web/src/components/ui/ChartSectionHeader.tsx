'use client';

import { useEffect, useRef, useState } from 'react';
import { HelpCircle } from 'lucide-react';

interface ChartSectionHeaderProps {
  /** 차트 위에 보이는 제목. 굵게 표시. */
  title: string;
  /** 항상 보이는 한 줄 회색 부제. 핵심 한 줄. */
  subtitle: string;
  /** ⓘ 클릭 시 펼쳐지는 상세 설명. 비개발자도 이해 가능한 톤. JSX 허용. */
  detail: React.ReactNode;
}

/**
 * 차트 섹션 헤더 — 제목 + 부제 + ⓘ 클릭 popover.
 * 사용자가 "이 지표가 뭐예요?" 자주 묻는 영역에 일관되게 사용.
 */
export function ChartSectionHeader({ title, subtitle, detail }: ChartSectionHeaderProps) {
  const [open, setOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // 바깥 클릭 시 닫기
  useEffect(() => {
    if (!open) return;
    function handler(e: MouseEvent) {
      const target = e.target as Node;
      if (popoverRef.current?.contains(target)) return;
      if (buttonRef.current?.contains(target)) return;
      setOpen(false);
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  // Esc로 닫기
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="mb-2 flex items-start gap-2">
      <div className="flex-1">
        <div className="flex items-center gap-1.5">
          <h4 className="text-sm font-semibold text-foreground-strong">{title}</h4>
          <div className="relative">
            <button
              ref={buttonRef}
              type="button"
              onClick={() => setOpen((v) => !v)}
              className="flex h-4 w-4 items-center justify-center rounded text-subtle-foreground transition-colors hover:text-foreground-bright"
              aria-label={`${title} 도움말`}
              aria-expanded={open}
            >
              <HelpCircle size={14} />
            </button>
            {open && (
              <div
                ref={popoverRef}
                role="dialog"
                aria-label={`${title} 상세 설명`}
                className="absolute left-0 top-6 z-20 w-80 rounded-lg border border-border-strong bg-surface-raised dark:border-control dark:bg-hover p-3 text-xs leading-relaxed text-foreground-bright shadow-xl"
              >
                {detail}
              </div>
            )}
          </div>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
      </div>
    </div>
  );
}
