import type { ComponentProps } from 'react';
import type { TabId } from './TabBar';
import { ChatSidebar } from './sidebars/ChatSidebar';
import { LoungeSidebar } from './sidebars/LoungeSidebar';
import { VideoSidebar } from './sidebars/VideoSidebar';
import { AttendanceSidebar } from './sidebars/AttendanceSidebar';
import { QuizSidebar } from './sidebars/QuizSidebar';
import { LabSidebar } from './sidebars/LabSidebar';
import { TilSidebar } from './sidebars/TilSidebar';
import { CaSidebar } from './sidebars/CaSidebar';

interface ActiveSidebarProps {
  activeTab: TabId;
  chatProps: ComponentProps<typeof ChatSidebar>;
}

export function ActiveSidebar({ activeTab, chatProps }: ActiveSidebarProps) {
  switch (activeTab) {
    case 'chat': return <ChatSidebar {...chatProps} />;
    case 'lounge': return <LoungeSidebar />;
    case 'video': return <VideoSidebar />;
    case 'attendance': return <AttendanceSidebar />;
    case 'quiz': return <QuizSidebar />;
    case 'lab': return <LabSidebar />;
    case 'til': return <TilSidebar />;
    case 'ca': return <CaSidebar />;
  }
}
