'use client';

import { useState } from 'react';
import { Sidebar } from './Sidebar';
import { TabBar, type TabId } from './TabBar';

interface AppShellProps {
  children?: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const [activeTab, setActiveTab] = useState<TabId>('chat');

  return (
    <div className="flex h-screen bg-zinc-950 text-white">
      <Sidebar />

      <div className="flex flex-1 flex-col">
        <TabBar activeTab={activeTab} onTabChange={setActiveTab} />

        <main className="flex-1 overflow-hidden">
          {activeTab === 'chat' && (
            <div className="flex h-full items-center justify-center text-zinc-500">
              채팅 영역 (Week 2)
            </div>
          )}
          {activeTab === 'video' && (
            <div className="flex h-full items-center justify-center text-zinc-500">
              화상 영역 (Week 3)
            </div>
          )}
          {activeTab === 'metaverse' && (
            <div className="flex h-full items-center justify-center text-zinc-500">
              메타버스 영역 (Phase 2)
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
