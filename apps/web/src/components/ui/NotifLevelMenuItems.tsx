'use client';

import { Bell, BellOff, Check } from 'lucide-react';
import type { NotifLevel } from '@/lib/notification-settings';

const OPTIONS: Array<{ value: NotifLevel; label: string; desc: string; icon: typeof Bell }> = [
  { value: 'MENTIONS', label: '멘션만', desc: '나를 멘션할 때만 알림', icon: Bell },
  { value: 'NONE', label: '알림 끄기', desc: '데스크톱·푸시·소리 끔', icon: BellOff },
];

/**
 * 채널 알림 레벨 선택지(멘션만 / 알림 끄기) — 헤더 종 드롭다운과 사이드바 케밥에서 공용.
 * 현재 레벨에 체크 표시. 항목 클릭 시 onSelect(level).
 */
export function NotifLevelMenuItems({
  level,
  onSelect,
}: {
  level: NotifLevel;
  onSelect: (level: NotifLevel) => void;
}) {
  return (
    <>
      {OPTIONS.map((opt) => {
        const Icon = opt.icon;
        const active = level === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={(e) => { e.stopPropagation(); onSelect(opt.value); }}
            className="flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-[#35373c]"
          >
            <Icon size={14} className="mt-0.5 flex-shrink-0 text-zinc-400" />
            <span className="flex-1">
              <span className="block text-[13px] text-zinc-200">{opt.label}</span>
              <span className="block text-[11px] text-zinc-500">{opt.desc}</span>
            </span>
            <Check size={14} className={`mt-0.5 flex-shrink-0 text-indigo-400 ${active ? '' : 'invisible'}`} />
          </button>
        );
      })}
    </>
  );
}
