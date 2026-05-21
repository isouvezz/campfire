import type { ComponentProps } from 'react';
import { ChatSidebar } from './sidebars/ChatSidebar';

interface ActiveSidebarProps {
  chatProps: ComponentProps<typeof ChatSidebar>;
}

// 탭바 제거 후 모든 화면(채팅/강의)에서 ChatSidebar 통일 노출.
// 강의 진입은 ChatSidebar 최상단 LectureEntry로 통일.
export function ActiveSidebar({ chatProps }: ActiveSidebarProps) {
  return <ChatSidebar {...chatProps} />;
}
