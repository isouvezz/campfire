'use client';

import { useEffect, useRef } from 'react';
import {
  MessageSquare, Map, Camera, FileText, Video,
  Wrench, Flame, Mountain,
} from 'lucide-react';

export const TAB_IDS = [
  'chat', 'lounge', 'attendance', 'quiz', 'video', 'lab', 'til', 'ca',
] as const;
export type TabId = typeof TAB_IDS[number];

interface TabBarProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  variant?: 'inline' | 'bottom-bar';
}

const TABS = [
  { id: 'chat' as const, label: '채팅', icon: MessageSquare },
  { id: 'lounge' as const, label: '라운지', icon: Map },
  { id: 'attendance' as const, label: '출석', icon: Camera },
  { id: 'quiz' as const, label: '퀴즈', icon: FileText },
  { id: 'video' as const, label: '강의', icon: Video },
  { id: 'lab' as const, label: '실습', icon: Wrench },
  { id: 'til' as const, label: 'TIL', icon: Flame },
  { id: 'ca' as const, label: 'CA', icon: Mountain },
] as const;

export function TabBar({ activeTab, onTabChange, variant = 'inline' }: TabBarProps) {
  const isBottomBar = variant === 'bottom-bar';
  const activeRef = useRef<HTMLButtonElement | null>(null);

  // 모바일 가로 스크롤: 활성 탭이 보이지 않으면 자동 중앙 정렬
  useEffect(() => {
    if (!isBottomBar) return;
    const el = activeRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [activeTab, isBottomBar]);

  return (
    <nav
      role="tablist"
      aria-label="콘텐츠 탭"
      className={
        `flex h-12 border-b border-[#202225] bg-[#2c2e35] ` +
        (isBottomBar ? 'overflow-x-auto scrollbar-none snap-x' : '')
      }
    >
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            ref={isActive ? activeRef : null}
            role="tab"
            aria-selected={isActive}
            onClick={() => onTabChange(tab.id)}
            className={
              `flex h-full shrink-0 items-center gap-1.5 px-4 text-sm font-medium transition-colors ` +
              (isBottomBar ? 'snap-center min-w-[88px] justify-center' : '') + ' ' +
              (isActive
                ? 'border-b-2 border-white text-white bg-white/5'
                : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/[0.02]')
            }
          >
            <Icon size={16} />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
