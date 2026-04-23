'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Menu, Search } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { TabBar, type TabId } from './TabBar';
import { ChatPanel } from '@/features/chat/components/ChatPanel';
import { VideoPanel } from '@/features/video/components/VideoPanel';
import { useSocket } from '@/features/chat/hooks/useSocket';
import { useUnreadCounts } from '@/features/chat/hooks/useUnreadCounts';
import { usePresence } from '@/features/chat/hooks/usePresence';
import { SearchModal } from '@/features/chat/components/SearchModal';
import { useVoiceChannel } from '@/features/voice/hooks/useVoiceChannel';
import { VoicePanel } from '@/features/voice/components/VoicePanel';
import { useLiveKit } from '@/features/video/hooks/useLiveKit';
import { useToast } from '@/components/ui/Toast';
import { useSession } from 'next-auth/react';
import type { EnrollmentDto, ChannelDto } from '@campfire/shared';

export function AppShell() {
  const { data: session } = useSession();
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState<TabId>('chat');
  const [classes, setClasses] = useState<EnrollmentDto[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [channels, setChannels] = useState<ChannelDto[]>([]);
  const [selectedChannel, setSelectedChannel] = useState<ChannelDto | null>(null);
  const [selectedChannelName, setSelectedChannelName] = useState<string | null>(null);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const { socket, isConnected } = useSocket();
  const socketRef = useRef(socket);
  socketRef.current = socket;
  const { unreadCounts, markAsRead } = useUnreadCounts(selectedClassId, selectedChannel?.id ?? null, socket);
  const { isOnline, getUserStatus } = usePresence(socket);
  const voice = useVoiceChannel(socket);
  const livekit = useLiveKit();
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [targetMessageId, setTargetMessageId] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isVoicePanelExpanded, setIsVoicePanelExpanded] = useState(true);
  const [isVoiceFullscreen, setIsVoiceFullscreen] = useState(false);

  // 브라우저 알림 권한 요청
  useEffect(() => {
    import('@/lib/browser-notification').then((m) => m.requestNotificationPermission());
  }, []);

  // UserPanel 상태 변경 → 소켓 전파
  useEffect(() => {
    function handleStatusChange(e: Event) {
      const detail = (e as CustomEvent).detail;
      socketRef.current?.emit('user:status:update', detail);
    }
    window.addEventListener('user-status-change', handleStatusChange);
    return () => window.removeEventListener('user-status-change', handleStatusChange);
  }, []);

  // 소켓 메시지 수신 시 브라우저 알림
  useEffect(() => {
    if (!socket) return;
    function handleNotification(payload: { userName: string; content: string; channelId: string }) {
      import('@/lib/browser-notification').then((m) => {
        m.showBrowserNotification(
          `${payload.userName}`,
          payload.content.substring(0, 100),
          () => { window.focus(); },
        );
      });
    }
    socket.on('chat:message:received', handleNotification);
    return () => { socket.off('chat:message:received', handleNotification); };
  }, [socket]);

  // Ctrl+K 검색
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

  // 문서 타이틀에 총 안읽은 수 표시
  useEffect(() => {
    let total = 0;
    for (const count of unreadCounts.values()) total += count;
    document.title = total > 0 ? `(${total > 99 ? '99+' : total}) Campfire` : 'Campfire';
  }, [unreadCounts]);

  // 다른 사용자의 채널 생성/삭제 수신 (ref로 안정적 참조)
  const selectedClassIdRef = useRef(selectedClassId);
  selectedClassIdRef.current = selectedClassId;
  const selectedChannelRef = useRef(selectedChannel);
  selectedChannelRef.current = selectedChannel;

  useEffect(() => {
    function handleCreated(e: Event) {
      const { classId: cId, channel } = (e as CustomEvent).detail as { classId: string; channel: ChannelDto };
      if (cId === selectedClassIdRef.current && channel) {
        setChannels((prev) => {
          if (prev.some((ch) => ch.id === channel.id)) return prev;
          return [...prev, channel];
        });
      }
    }
    function handleDeleted(e: Event) {
      const { classId: cId, channelId: chId } = (e as CustomEvent).detail as { classId: string; channelId: string };
      if (cId === selectedClassIdRef.current) {
        setChannels((prev) => prev.filter((ch) => ch.id !== chId));
        if (selectedChannelRef.current?.id === chId) {
          setSelectedChannel(null);
          setSelectedChannelName(null);
        }
      }
    }
    window.addEventListener('channel-created', handleCreated);
    window.addEventListener('channel-deleted', handleDeleted);
    return () => {
      window.removeEventListener('channel-created', handleCreated);
      window.removeEventListener('channel-deleted', handleDeleted);
    };
  }, []); // mount 1회만 — ref로 최신값 참조

  // 초기 로딩 — 클래스 + 첫 클래스 채널을 한 번에 가져옴 (워터폴 제거)
  const initialLoadedRef = useRef(false);

  useEffect(() => {
    if (initialLoadedRef.current) return;
    initialLoadedRef.current = true;

    setIsLoadingData(true);
    fetch('/api/v1/init')
      .then((r) => { if (!r.ok) throw new Error('Failed'); return r.json(); })
      .then((json: { data: { classes: EnrollmentDto[]; channels: ChannelDto[] } }) => {
        const { classes: cls, channels: chs } = json.data;
        setClasses(cls);

        if (cls.length > 0) {
          setSelectedClassId(cls[0]!.classId);
        }

        if (chs.length > 0) {
          setChannels(chs);
          const first = chs[0]!;
          setSelectedChannel(first);
          setSelectedChannelName(first.name);

          const voiceIds = chs.filter((c: ChannelDto) => c.type === 'VOICE').map((c: ChannelDto) => c.id);
          if (voiceIds.length > 0) voice.fetchParticipants(voiceIds);

          // 소켓에 채널 룸 join 요청 (autoJoinChannels 대체)
          const allChannelIds = chs.map((c: ChannelDto) => c.id);
          window.dispatchEvent(new CustomEvent('socket-join-channels', { detail: allChannelIds }));
        }

        // DM 채널도 join
        fetch('/api/v1/dm')
          .then((r) => r.ok ? r.json() : null)
          .then((json) => {
            if (json?.data) {
              const dmIds = (json.data as { channelId: string }[]).map((d) => d.channelId);
              window.dispatchEvent(new CustomEvent('socket-join-channels', { detail: dmIds }));
            }
          })
          .catch(() => {});
      })
      .catch(() => { toast('초기 데이터 로드 실패', 'error'); })
      .finally(() => setIsLoadingData(false));
  }, []);

  // 클래스 전환 시 채널 목록 로드 (초기 로딩 이후에만)
  const prevClassIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!selectedClassId) return;
    // 초기 로딩에서 이미 처리한 첫 클래스는 스킵
    if (prevClassIdRef.current === null) {
      prevClassIdRef.current = selectedClassId;
      return;
    }
    if (prevClassIdRef.current === selectedClassId) return;
    prevClassIdRef.current = selectedClassId;

    fetch(`/api/v1/classes/${selectedClassId}/channels`)
      .then((r) => { if (!r.ok) throw new Error('Failed'); return r.json(); })
      .then((json: { data: ChannelDto[] }) => {
        setChannels(json.data);
        if (json.data.length > 0) {
          const first = json.data[0]!;
          setSelectedChannel(first);
          setSelectedChannelName(first.name);
        } else {
          setSelectedChannel(null);
          setSelectedChannelName(null);
        }
        const voiceIds = json.data.filter((c: ChannelDto) => c.type === 'VOICE').map((c: ChannelDto) => c.id);
        if (voiceIds.length > 0) voice.fetchParticipants(voiceIds);

        // 새 클래스의 채널들도 소켓 join
        const channelIds = json.data.map((c: ChannelDto) => c.id);
        window.dispatchEvent(new CustomEvent('socket-join-channels', { detail: channelIds }));
      })
      .catch(() => { toast('채널 목록 로드 실패', 'error'); });
  }, [selectedClassId]);

  const handleClassSelect = useCallback((classId: string) => {
    setSelectedClassId(classId);
    setSelectedChannel(null);
    setSelectedChannelName(null);
    setIsSidebarOpen(false);
  }, []);

  const handleChannelSelect = useCallback((channel: ChannelDto) => {
    setSelectedChannel(channel);
    setSelectedChannelName(channel.name);
    setTargetMessageId(null);
    setActiveTab('chat');
    setIsSidebarOpen(false);
  }, []);

  const handleDmSelect = useCallback((channelId: string, userName: string) => {
    setSelectedChannel({ id: channelId, classId: '', name: userName, type: 'DM', createdAt: '' });
    setSelectedChannelName(userName);
    setTargetMessageId(null);
    setActiveTab('chat');
    setIsSidebarOpen(false);
  }, []);

  const creatingRef = useRef(false);
  const handleCreateChannel = useCallback(async (name: string, type: string, isPrivate: boolean = false) => {
    if (!selectedClassId || creatingRef.current) return;
    creatingRef.current = true;
    try {
      const res = await fetch(`/api/v1/classes/${selectedClassId}/channels`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, type, isPrivate }),
      });
      if (res.ok) {
        const json = await res.json() as { data: ChannelDto };
        setChannels((prev) => [...prev, json.data]);
        handleChannelSelect(json.data);
        toast(`#${name} 채널이 생성되었습니다`, 'success');
        // 새 채널 소켓 룸 join + 다른 사용자에게 알림
        window.dispatchEvent(new CustomEvent('socket-join-channels', { detail: [json.data.id] }));
        socketRef.current?.emit('channel:created', { classId: selectedClassId, channel: json.data });
      } else {
        const err = await res.json() as { error?: { message?: string } };
        toast(err.error?.message ?? '채널 생성 실패', 'error');
      }
    } finally {
      creatingRef.current = false;
    }
  }, [selectedClassId, handleChannelSelect, toast]);

  const handleDeleteChannel = useCallback(async (channelId: string) => {
    // 삭제 전에 classId 캡처 (channels에서 조회)
    let deletedClassId: string | undefined;
    setChannels((prev) => {
      const ch = prev.find((c) => c.id === channelId);
      deletedClassId = ch?.classId;
      return prev;
    });

    const res = await fetch(`/api/v1/channels/${channelId}`, { method: 'DELETE' });
    if (res.ok) {
      setChannels((prev) => prev.filter((ch) => ch.id !== channelId));
      if (selectedChannel?.id === channelId) {
        setSelectedChannel(null);
        setSelectedChannelName(null);
      }
      toast('채널이 삭제되었습니다', 'success');
      if (deletedClassId) {
        socketRef.current?.emit('channel:deleted', { classId: deletedClassId, channelId });
      }
    } else {
      const err = await res.json() as { error?: { message?: string } };
      toast(err.error?.message ?? '채널 삭제 실패', 'error');
    }
  }, [selectedChannel, toast]);

  const handleUpdateChannel = useCallback(async (channelId: string, name: string, description?: string | null) => {
    const body: { name: string; description?: string | null } = { name };
    if (description !== undefined) body.description = description;
    const res = await fetch(`/api/v1/channels/${channelId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const json = await res.json() as { data: ChannelDto };
      setChannels((prev) => prev.map((ch) => ch.id === channelId ? { ...ch, name: json.data.name, description: json.data.description } : ch));
      if (selectedChannel?.id === channelId) {
        setSelectedChannelName(json.data.name);
        setSelectedChannel((prev) => prev ? { ...prev, description: json.data.description } : prev);
      }
      toast('채널이 수정되었습니다', 'success');
    } else {
      toast('채널 수정 실패', 'error');
    }
  }, [selectedChannel, toast]);

  const handleReorderChannels = useCallback(async (reorderedChannels: ChannelDto[]) => {
    // 낙관적 업데이트 — 텍스트 채널만 교체, 음성/DM은 유지
    setChannels((prev) => {
      const nonText = prev.filter((ch) => ch.type === 'DM' || ch.type === 'VOICE');
      return [...reorderedChannels, ...nonText];
    });

    // 변경된 채널의 position을 서버에 반영
    const results = await Promise.all(
      reorderedChannels.map(async (ch) => {
        const res = await fetch(`/api/v1/channels/${ch.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ position: ch.position }),
        });
        return res.ok;
      }),
    );

    if (results.some((ok) => !ok)) {
      toast('채널 순서 저장 실패', 'error');
    }
  }, [toast]);

  // 현재 클래스에서의 역할
  const currentClassRole = useMemo(() => classes.find((c) => c.classId === selectedClassId)?.role, [classes, selectedClassId]);

  // SearchModal용 채널 목록 메모이제이션
  const searchableChannels = useMemo(() =>
    channels.filter((c) => c.type !== 'DM' && c.type !== 'VOICE').map((c) => ({ id: c.id, name: c.name })),
    [channels],
  );
  const userRole = session?.user?.role === 'ADMIN' ? 'ADMIN' : currentClassRole;

  return (
    <div className="flex h-screen bg-zinc-950 text-white">
      <Sidebar
        classes={classes}
        selectedClassId={selectedClassId}
        channels={channels}
        selectedChannelId={selectedChannel?.id ?? null}
        unreadCounts={unreadCounts}
        isLoading={isLoadingData}
        onClassSelect={handleClassSelect}
        onChannelSelect={handleChannelSelect}
        onDmSelect={handleDmSelect}
        onCreateChannel={handleCreateChannel}
        onUpdateChannel={handleUpdateChannel}
        onDeleteChannel={handleDeleteChannel}
        onReorderChannels={handleReorderChannels}
        onVoiceJoin={voice.join}
        onVoiceLeave={voice.leave}
        voiceActiveChannelId={voice.activeChannelId}
        voiceIsConnecting={voice.isConnecting}
        voiceParticipants={voice.participants}
        voiceParticipantStates={voice.participantStates}
        userRole={userRole}
        isOnline={isOnline}
        getUserStatus={getUserStatus}
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      <div className="flex flex-1 flex-col min-w-0">
        {/* 모바일 헤더 */}
        <div className="flex items-center gap-2 border-b border-zinc-800 bg-zinc-900 px-3 py-2 md:hidden">
          <button onClick={() => setIsSidebarOpen(true)} className="rounded p-1 text-zinc-400 hover:text-white">
            <Menu size={20} />
          </button>
          <span className="flex-1 truncate text-sm font-medium text-zinc-300">
            {selectedChannelName
              ? selectedChannel?.type === 'DM'
                ? `@ ${selectedChannelName}`
                : `# ${selectedChannelName}`
              : 'Campfire'}
          </span>
          <button onClick={() => setIsSearchOpen(true)} className="rounded p-1 text-zinc-400 hover:text-white">
            <Search size={18} />
          </button>
        </div>

        <div className="hidden md:block">
          <TabBar activeTab={activeTab} onTabChange={setActiveTab} />
        </div>

        {/* 소켓 연결 해제 배너 */}
        {socket && !isConnected && (
          <div className="bg-red-900/80 px-4 py-1.5 text-center text-xs text-red-200">
            서버와 연결이 끊어졌습니다. 재연결 중...
          </div>
        )}

        <main id="main-content" className="flex-1 overflow-hidden" role="main">
          {/* 보이스 전체화면 모드 — 메인 영역 전체를 차지 */}
          {voice.connection && isVoiceFullscreen ? (
            <VoicePanel
              token={voice.connection.token}
              serverUrl={voice.connection.livekitUrl}
              channelName={voice.connection.channelName}
              isExpanded={true}
              isFullscreen={true}
              onToggleExpand={() => {}}
              onToggleFullscreen={() => setIsVoiceFullscreen(false)}
              onLeave={() => { voice.leave(); setIsVoiceFullscreen(false); }}
            />
          ) : (
          <>
          <div className={activeTab === 'chat' ? 'h-full' : 'hidden'}>
            <ChatPanel
              channelId={selectedChannel?.id ?? null}
              channelName={selectedChannelName}
              channelDescription={selectedChannel?.description}
              channelType={selectedChannel?.type}
              classId={selectedClassId}
              classRole={currentClassRole}
              isPrivateChannel={selectedChannel?.isPrivate ?? false}
              socket={socket}
              getUserStatus={getUserStatus}
              onMarkAsRead={markAsRead}
              onSearchOpen={() => setIsSearchOpen(true)}
              onMentionNavigate={(chId, msgId) => {
                const ch = channels.find((c) => c.id === chId);
                if (ch) handleChannelSelect(ch);
                setTargetMessageId(msgId);
              }}
              targetMessageId={targetMessageId}
              onNavigateDm={async (targetUserId) => {
                const res = await fetch('/api/v1/dm', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ targetUserId }),
                });
                if (res.ok) {
                  const json = await res.json() as { data: { channelId: string; otherUser: { name: string } } };
                  handleDmSelect(json.data.channelId, json.data.otherUser.name);
                  // 사이드바 DM 목록 즉시 갱신
                  window.dispatchEvent(new Event('dm-list-refresh'));
                  // 소켓으로 상대방에게 알림
                  socketRef.current?.emit('dm:created', { targetUserId, channelId: json.data.channelId });
                }
              }}
            />
          </div>
          {/* VideoPanel은 항상 마운트 — 내부에서 mode(full/pip)를 전환 */}
          <div className={activeTab === 'video' ? 'h-full' : 'h-0 overflow-hidden'}>
            <VideoPanel
              classId={selectedClassId}
              connection={livekit.connection}
              isConnecting={livekit.isConnecting}
              error={livekit.error}
              isActiveTab={activeTab === 'video'}
              socket={socket}
              currentUserId={session?.user?.id ?? ''}
              currentClassRole={currentClassRole}
              onConnect={livekit.connect}
              onDisconnect={livekit.disconnect}
              onSwitchToVideoTab={() => setActiveTab('video')}
            />
          </div>
          </>
          )}
        </main>

        {/* 보이스 룸 — 하단 패널 (전체화면이 아닐 때만 표시) */}
        {voice.connection && !isVoiceFullscreen && (
          <VoicePanel
            token={voice.connection.token}
            serverUrl={voice.connection.livekitUrl}
            channelName={voice.connection.channelName}
            isExpanded={isVoicePanelExpanded}
            isFullscreen={false}
            onToggleExpand={() => setIsVoicePanelExpanded((v) => !v)}
            onToggleFullscreen={() => setIsVoiceFullscreen(true)}
            onLeave={voice.leave}
          />
        )}

        {/* 모바일 하단 탭 바 */}
        <div className="md:hidden">
          <TabBar activeTab={activeTab} onTabChange={setActiveTab} />
        </div>
      </div>

      <SearchModal
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        channels={searchableChannels}
        onNavigate={(channelId, messageId) => {
          // 채널 찾기
          const ch = channels.find((c) => c.id === channelId);
          if (ch) {
            handleChannelSelect(ch);
          } else {
            // DM이나 다른 클래스 채널일 수 있음 — 직접 설정
            setSelectedChannel({ id: channelId, classId: '', name: '', type: 'TEXT', createdAt: '' });
            setSelectedChannelName('');
          }
          setTargetMessageId(messageId);
          setActiveTab('chat');
          setIsSearchOpen(false);
        }}
      />
    </div>
  );
}
