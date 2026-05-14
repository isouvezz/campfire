'use client';

import { MessageSquare, Video, Coffee } from 'lucide-react';

export type TabId = 'chat' | 'video' | 'lounge';

interface TabBarProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  /**
   * `inline`: 데스크톱 콘텐츠 영역 상단에 inline 노출 (기본).
   * `bottom-bar`: 모바일 하단 풀폭 탭 바 — 각 탭이 flex-1로 viewport 가로를 균등 분할.
   * 이전엔 둘 다 `flex` 기본값(left-align)이라 모바일에서 탭 2개가 좌측 156px만 차지하고
   * 우측이 비어 사용자가 빈 공간을 탭하면 동작 없음 — 모바일에서 어색.
   */
  variant?: 'inline' | 'bottom-bar';
}

const TABS = [
  { id: 'chat' as const, label: '채팅', icon: MessageSquare },
  { id: 'video' as const, label: '강의', icon: Video },
  { id: 'lounge' as const, label: '라운지', icon: Coffee },
] as const;

export function TabBar({ activeTab, onTabChange, variant = 'inline' }: TabBarProps) {
  const isBottomBar = variant === 'bottom-bar';
  return (
    // h-12로 사이드바 로고 영역과 정확히 같은 높이.
    <nav role="tablist" aria-label="콘텐츠 탭" className={`flex h-12 border-b border-[#202225] bg-[#2c2e35] ${isBottomBar ? 'justify-around' : ''}`}>
      {TABS.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;

        return (
          <button
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            onClick={() => onTabChange(tab.id)}
            className={`flex h-full items-center gap-1.5 px-4 text-sm font-medium transition-colors ${isBottomBar ? 'flex-1 justify-center' : ''} ${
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
