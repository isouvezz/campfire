'use client';

import { MessageSquare, Video } from 'lucide-react';

export type TabId = 'chat' | 'video';

interface TabBarProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
}

const TABS = [
  { id: 'chat' as const, label: '채팅', icon: MessageSquare },
  { id: 'video' as const, label: '화상', icon: Video },
] as const;

export function TabBar({ activeTab, onTabChange }: TabBarProps) {
  return (
    <nav role="tablist" aria-label="콘텐츠 탭" className="flex border-b border-[#202225] bg-[#2c2e35]">
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;

        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            onClick={() => onTabChange(tab.id)}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium transition-colors ${
              isActive
                ? 'border-b-2 border-white text-white bg-white/5'
                : 'text-zinc-500 hover:text-zinc-300 hover:bg-white/[0.02]'
            }`}
          >
            <Icon size={16} />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
