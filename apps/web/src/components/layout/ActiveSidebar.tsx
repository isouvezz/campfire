import type { ComponentProps } from 'react';
import type { TabId } from './TabBar';
import { ChatSidebar } from './sidebars/ChatSidebar';
import { LoungeSidebar } from './sidebars/LoungeSidebar';
import { VideoSidebar } from './sidebars/VideoSidebar';

interface ActiveSidebarProps {
  activeTab: TabId;
  chatProps: ComponentProps<typeof ChatSidebar>;
}

export function ActiveSidebar({ activeTab, chatProps }: ActiveSidebarProps) {
  switch (activeTab) {
    case 'chat': return <ChatSidebar {...chatProps} />;
    case 'lounge': return <LoungeSidebar />;
    case 'video': return <VideoSidebar />;
  }
}
