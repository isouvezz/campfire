'use client';

import { useCallback, useEffect, useState } from 'react';
import { Sidebar } from './Sidebar';
import { TabBar, type TabId } from './TabBar';
import { ChatPanel } from '@/features/chat/components/ChatPanel';
import { useSocket } from '@/features/chat/hooks/useSocket';
import type { EnrollmentDto, ChannelDto } from '@campfire/shared';

export function AppShell() {
  const [activeTab, setActiveTab] = useState<TabId>('chat');
  const [classes, setClasses] = useState<EnrollmentDto[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [channels, setChannels] = useState<ChannelDto[]>([]);
  const [selectedChannel, setSelectedChannel] = useState<ChannelDto | null>(null);
  const { socket } = useSocket();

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
        onClassSelect={handleClassSelect}
        onChannelSelect={handleChannelSelect}
      />

      <div className="flex flex-1 flex-col">
        <TabBar activeTab={activeTab} onTabChange={setActiveTab} />

        <main className="flex-1 overflow-hidden">
          {activeTab === 'chat' && (
            <ChatPanel
              channelId={selectedChannel?.id ?? null}
              channelName={selectedChannel?.name ?? null}
              socket={socket}
            />
          )}
          {activeTab === 'video' && (
            <div className="flex h-full items-center justify-center text-zinc-500">
              화상 영역 (Week 3)
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
