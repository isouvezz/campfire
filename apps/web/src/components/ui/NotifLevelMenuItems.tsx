'use client';

import { Bell, BellOff, BellRing, Check } from 'lucide-react';
import type { NotifLevel } from '@/lib/notification-settings';

// DM은 '멘션' 개념이 없어(모든 메시지가 직접 전달) MENTIONS=알림 켬 의미. 라벨을 맥락에 맞게 바꾼다.
function options(variant: 'channel' | 'dm'): Array<{ value: NotifLevel; label: string; desc: string; icon: typeof Bell }> {
  if (variant === 'dm') {
    return [
      { value: 'MENTIONS', label: '알림 받기', desc: '모든 메시지 알림', icon: Bell },
      { value: 'NONE', label: '알림 끄기', desc: '데스크톱·푸시·소리 끔', icon: BellOff },
    ];
  }
  return [
    { value: 'ALL', label: '전체 메시지', desc: '모든 새 메시지 알림', icon: BellRing },
    { value: 'MENTIONS', label: '멘션만', desc: '나를 멘션할 때만 알림', icon: Bell },
    { value: 'NONE', label: '알림 끄기', desc: '데스크톱·푸시·소리 끔', icon: BellOff },
  ];
}

/**
 * 채널 알림 레벨 선택지(멘션만/알림 받기 / 알림 끄기) — 헤더 종 드롭다운과 사이드바 케밥에서 공용.
 * 현재 레벨에 체크. role="menuitem"으로 메뉴 시맨틱 충족.
 */
export function NotifLevelMenuItems({
  level,
  onSelect,
  variant = 'channel',
}: {
  level: NotifLevel;
  onSelect: (level: NotifLevel) => void;
  variant?: 'channel' | 'dm';
}) {
  return (
    <>
      {options(variant).map((opt) => {
        const Icon = opt.icon;
        const active = level === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="menuitem"
            onClick={(e) => { e.stopPropagation(); onSelect(opt.value); }}
            className="flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-surface-hover"
          >
            <Icon size={14} className="mt-0.5 flex-shrink-0 text-muted-foreground" />
            <span className="flex-1">
              <span className="block text-[13px] text-foreground-bright">{opt.label}</span>
              <span className="block text-[11px] text-subtle-foreground">{opt.desc}</span>
            </span>
            <Check size={14} className={`mt-0.5 flex-shrink-0 text-indigo-600 dark:text-indigo-400 ${active ? '' : 'invisible'}`} />
          </button>
        );
      })}
    </>
  );
}
