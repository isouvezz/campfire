'use client';

import { useCallback, useEffect, useState } from 'react';
import { Sidebar } from './Sidebar';
import { TabBar, type TabId } from './TabBar';
import { ChatPanel } from '@/features/chat/components/ChatPanel';
import { VideoPanel } from '@/features/video/components/VideoPanel';
import { useSocket } from '@/features/chat/hooks/useSocket';
import { useUnreadCounts } from '@/features/chat/hooks/useUnreadCounts';
import { SearchModal } from '@/features/chat/components/SearchModal';
import type { EnrollmentDto, ChannelDto } from '@campfire/shared';

export function AppShell() {
  const [activeTab, setActiveTab] = useState<TabId>('chat');
  const [classes, setClasses] = useState<EnrollmentDto[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [channels, setChannels] = useState<ChannelDto[]>([]);
  const [selectedChannel, setSelectedChannel] = useState<ChannelDto | null>(null);
  const { socket } = useSocket();
  const { unreadCounts, markAsRead } = useUnreadCounts(selectedClassId, selectedChannel?.id ?? null, socket);
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  // Ctrl+K 검색 단축키
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setIsSearchOpen((v) => !v);
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  // 클래스 목록 로드
  useEffect(() => {
    fetch('/api/v1/classes')
      .then((r) => r.json())
      .then((json: { data: EnrollmentDto[] }) => {
        setClasses(json.data);
        if (json.data.length > 0 && !selectedClassId) {
          setSelectedClassId(json.data[0]!.classId);
        }
      })
      .catch(() => {});
  }, []);

  // 채널 목록 로드
  useEffect(() => {
    if (!selectedClassId) return;
    fetch(`/api/v1/classes/${selectedClassId}/channels`)
      .then((r) => r.json())
      .then((json: { data: ChannelDto[] }) => {
        setChannels(json.data);
        if (json.data.length > 0) {
          setSelectedChannel(json.data[0]!);
        }
      })
      .catch(() => {});
  }, [selectedClassId]);

  const handleClassSelect = useCallback((classId: string) => {
    setSelectedClassId(classId);
    setSelectedChannel(null);
  }, []);

  const handleChannelSelect = useCallback((channel: ChannelDto) => {
    setSelectedChannel(channel);
  }, []);

  return (
    <div className="flex h-screen bg-zinc-950 text-white">
      <Sidebar
        classes={classes}
        selectedClassId={selectedClassId}
        channels={channels}
        selectedChannelId={selectedChannel?.id ?? null}
        unreadCounts={unreadCounts}
        onClassSelect={handleClassSelect}
        onChannelSelect={handleChannelSelect}
      />

      <div className="flex flex-1 flex-col">
        <TabBar activeTab={activeTab} onTabChange={setActiveTab} />

        <main className="flex-1 overflow-hidden">
          {/*
            화상 연결 유지 정책:
            - VideoPanel은 항상 마운트 (display:none으로 숨김)
            - 탭 전환 시 LiveKit 연결이 끊기지 않음
            - ChatPanel은 채팅 탭에서만 표시
          */}
          <div className={activeTab === 'chat' ? 'h-full' : 'hidden'}>
            <ChatPanel
              channelId={selectedChannel?.id ?? null}
              channelName={selectedChannel?.name ?? null}
              classId={selectedClassId}
              socket={socket}
              onMarkAsRead={markAsRead}
            />
          </div>
          <div className={activeTab === 'video' ? 'h-full' : 'hidden'}>
            <VideoPanel classId={selectedClassId} />
          </div>
        </main>
      </div>

      <SearchModal
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
      />
    </div>
  );
}
