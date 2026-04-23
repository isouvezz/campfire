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
    <nav className="flex border-b border-zinc-800 bg-zinc-900">
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;

        return (
          <button
            key={tab.id}
            onClick={() => onTabChange(tab.id)}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium transition-colors ${
              isActive
                ? 'border-b-2 border-orange-500 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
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
