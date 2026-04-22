'use client';

import { MessageSquare, Video, Globe } from 'lucide-react';

export type TabId = 'chat' | 'video' | 'metaverse';

interface TabBarProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
}

const TABS = [
  { id: 'chat' as const, label: '채팅', icon: MessageSquare },
  { id: 'video' as const, label: '화상', icon: Video },
  { id: 'metaverse' as const, label: '메타버스', icon: Globe, disabled: true },
] as const;

export function TabBar({ activeTab, onTabChange }: TabBarProps) {
  return (
    <nav className="flex border-b border-zinc-800 bg-zinc-900">
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        const isDisabled = 'disabled' in tab && tab.disabled;

        return (
          <button
            key={tab.id}
            onClick={() => !isDisabled && onTabChange(tab.id)}
            disabled={isDisabled}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium transition-colors ${
              isActive
                ? 'border-b-2 border-orange-500 text-white'
                : isDisabled
                  ? 'cursor-not-allowed text-zinc-600'
                  : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Icon size={16} />
            <span>{tab.label}</span>
            {isDisabled && (
              <span className="ml-1 rounded bg-zinc-800 px-1 py-0.5 text-[10px] text-zinc-500">
                Phase 2
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
