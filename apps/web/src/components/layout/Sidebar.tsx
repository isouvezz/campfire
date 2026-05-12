'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Hash, Megaphone, ChevronDown, ChevronRight, X, PhoneOff, Lock, Settings } from 'lucide-react';
import { DndContext, closestCenter, type DragEndEvent, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useSearchParams } from 'next/navigation';
import { FavoritesSection } from './FavoritesSection';
import { CreateChannelModal } from '@/components/ui/CreateChannelModal';
import { ChannelSettingsModal } from '@/components/ui/ChannelSettingsModal';
import { ClassSettingsModal } from '@/components/ui/ClassSettingsModal';
import { canEditClassSettings, TAB_IDS, type TabId } from '@/components/ui/ClassSettingsModal/_lib';
import { UserStatusPopup } from '@/components/ui/UserStatusPopup';
import { ProfileSettingsModal } from '@/components/ui/ProfileSettingsModal';
import { useSession } from 'next-auth/react';
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';
import { LogoRenderer } from '@/components/ui/LogoRenderer';
import { ColorDot } from '@/components/ui/ColorDot';
import { useClassBranding } from '@/hooks/useClassBranding';
import type { EnrollmentDto, ChannelDto } from '@campfire/shared';
import { isManagementRole } from '@campfire/shared';

// notificationsLoaded=false일 때 effectiveUnread로 쓰는 stable empty Map (재렌더 트리거 방지).
const EMPTY_UNREAD_MAP = new Map<string, number>();

interface DmConversation {
  channelId: string;
  otherUser: { id: string; name: string; avatarUrl?: string | null };
  lastMessage: { content: string; createdAt: string } | null;
  lastMessageAt: string;
}

interface SidebarProps {
  classes: EnrollmentDto[];
  selectedClassId: string | null;
  channels: ChannelDto[];
  selectedChannelId: string | null;
  unreadCounts: Map<string, number>;
  threadReplyUnreadByChannel?: Map<string, number>;
  /** unread + thread notification fetch 완료 여부. false면 badge 미렌더로 0→N flash 차단. */
  notificationsLoaded?: boolean;
  userRole?: string;
  onClassSelect: (classId: string) => void;
  onChannelSelect: (channel: ChannelDto) => void;
  onDmSelect?: (channelId: string, userName: string) => void;
  onCreateChannel?: (input: {
    name: string;
    type: 'TEXT' | 'ANNOUNCEMENT' | 'VOICE';
    isPrivate: boolean;
    allowManagerBypass: boolean;
    initialMemberIds: string[];
    initialGroupIds: string[];
  }) => void;
  onUpdateChannel?: (channelId: string, name: string, description?: string | null) => void;
  onDeleteChannel?: (channelId: string) => void;
  onReorderChannels?: (reorderedChannels: ChannelDto[]) => void;
  onVoiceJoin?: (channelId: string) => void;
  onVoiceLeave?: () => void;
  voiceActiveChannelId?: string | null;
  voiceIsConnecting?: boolean;
  voiceParticipants?: Map<string, { userId: string; userName: string }[]>;
  voiceParticipantStates?: Map<string, { isMuted: boolean; isSpeaking: boolean }>;
  isOnline?: (userId: string) => boolean;
  getUserStatus?: (userId: string) => string;
  isLoading?: boolean;
  isOpen?: boolean;
  onClose?: () => void;
}

export const Sidebar = memo(function Sidebar({
  classes,
  selectedClassId,
  channels,
  selectedChannelId,
  unreadCounts,
  threadReplyUnreadByChannel,
  notificationsLoaded,
  userRole,
  onClassSelect,
  onChannelSelect,
  onDmSelect,
  onCreateChannel,
  onUpdateChannel,
  onDeleteChannel,
  onReorderChannels,
  onVoiceJoin,
  onVoiceLeave,
  voiceActiveChannelId,
  voiceIsConnecting,
  voiceParticipants,
  voiceParticipantStates,
  isOnline: _isOnline,
  getUserStatus,
  isLoading,
  isOpen = true,
  onClose,
}: SidebarProps) {
  const [dmList, setDmList] = useState<DmConversation[]>([]);
  // notificationsLoaded 전엔 empty Map 취급 — badge 미렌더로 0→N flash 차단.
  // notificationsLoaded는 default true (다른 callsite의 위치적 회귀 없게).
  const ready = notificationsLoaded !== false;
  const effectiveUnread = ready ? unreadCounts : EMPTY_UNREAD_MAP;
  const effectiveThreadUnread = ready ? threadReplyUnreadByChannel : undefined;
  // unread 우선 정렬 — unread 있는 DM이 최상단, 그 안에서 lastMessageAt desc
  const sortedDmList = useMemo(() => [...dmList].sort((a, b) => {
    const aUnread = (effectiveUnread.get(a.channelId) ?? 0) > 0 ? 1 : 0;
    const bUnread = (effectiveUnread.get(b.channelId) ?? 0) > 0 ? 1 : 0;
    if (aUnread !== bUnread) return bUnread - aUnread;
    return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
  }), [dmList, effectiveUnread]);

  // DM hide (사이드바에서 숨기기) — A 정책 — 본인만 hide
  // spec: docs/superpowers/specs/2026-05-08-dm-leave-design.md
  const [hideDmTarget, setHideDmTarget] = useState<{ channelId: string; userName: string } | null>(null);
  const [hidingDm, setHidingDm] = useState(false);

  const handleHideDm = useCallback(async () => {
    if (!hideDmTarget) return;
    setHidingDm(true);
    try {
      const res = await fetch(`/api/v1/dm/${hideDmTarget.channelId}`, { method: 'DELETE' });
      if (res.ok) {
        setDmList((prev) => prev.filter((d) => d.channelId !== hideDmTarget.channelId));
        window.dispatchEvent(new Event('dm-list-refresh'));
      } else {
        console.error('[Sidebar] DM hide failed', await res.text());
      }
    } catch (err) {
      console.error('[Sidebar] DM hide network error', err);
    } finally {
      setHidingDm(false);
      setHideDmTarget(null);
    }
  }, [hideDmTarget]);

  // DM 진입 시 selectedClassId가 null이 되어도 사이드바에 마지막 선택 클래스 highlight 유지.
  // localStorage persist로 새로고침 후에도 유지.
  const [lastClassId, setLastClassId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    try { return window.localStorage.getItem('campfire.lastClassId'); } catch { return null; }
  });

  useEffect(() => {
    if (selectedClassId) {
      setLastClassId(selectedClassId);
      try { window.localStorage.setItem('campfire.lastClassId', selectedClassId); } catch { /* ignore */ }
    }
  }, [selectedClassId]);

  const visualSelectedClassId = selectedClassId ?? lastClassId;
  const branding = useClassBranding(visualSelectedClassId);
  const [channelsCollapsed, setChannelsCollapsed] = useState(false);
  const [dmCollapsed, setDmCollapsed] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [settingsChannel, setSettingsChannel] = useState<ChannelDto | null>(null);
  const [showClassSettings, setShowClassSettings] = useState(false);

  const searchParams = useSearchParams();
  const [initialSettingsTab, setInitialSettingsTab] = useState<TabId | undefined>(undefined);

  useEffect(() => {
    const tab = searchParams?.get('settings');
    if (tab && (TAB_IDS as readonly string[]).includes(tab) && selectedClassId) {
      setInitialSettingsTab(tab as TabId);
      setShowClassSettings(true);
      // Clean URL — remove query param after capturing
      const url = new URL(window.location.href);
      url.searchParams.delete('settings');
      window.history.replaceState({}, '', url.pathname + url.search);
    }
  }, [searchParams, selectedClassId]);

  const canCreateChannel = userRole === 'ADMIN' || isManagementRole(userRole);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 10 } }));

  const favoriteChannels = useMemo(
    () =>
      channels
        .filter((ch) => ch.type !== 'DM' && ch.type !== 'VOICE' && ch.isFavorited)
        .sort((a, b) => (a.favoritePosition ?? 0) - (b.favoritePosition ?? 0)),
    [channels],
  );

  const handleFavoritesReorder = useCallback(async (channelIds: string[]) => {
    if (!selectedClassId) return;
    try {
      const res = await fetch('/api/v1/users/me/favorites/reorder', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ classId: selectedClassId, channelIds }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        console.error('[Sidebar] favorites reorder failed', (json as { error?: { message?: string } })?.error?.message);
        return;
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('campfire:channels:refetch'));
      }
    } catch (err) {
      console.error('[Sidebar] favorites reorder network error', err);
    }
  }, [selectedClassId]);

  // 외부(빈 채팅창 placeholder 등)에서 채널 만들기 모달 열기 트리거
  useEffect(() => {
    function handleOpenCreateChannel() {
      if (canCreateChannel) setShowCreateModal(true);
    }
    window.addEventListener('open-create-channel-modal', handleOpenCreateChannel);
    return () => window.removeEventListener('open-create-channel-modal', handleOpenCreateChannel);
  }, [canCreateChannel]);

  // DM 목록 로드
  useEffect(() => {
    function loadDms() {
      fetch('/api/v1/dm')
        .then((r) => r.ok ? r.json() : null)
        .then((json) => {
          if (json?.data) setDmList(json.data as DmConversation[]);
        })
        .catch(() => {});
    }
    loadDms();
    const interval = setInterval(loadDms, 60000);

    // DM 생성/수신 이벤트로 즉시 갱신
    function handleDmRefresh() { loadDms(); }
    window.addEventListener('dm-list-refresh', handleDmRefresh);

    return () => {
      clearInterval(interval);
      window.removeEventListener('dm-list-refresh', handleDmRefresh);
    };
  }, []);

  return (
    <>
      {/* 모바일 오버레이 */}
      {isOpen && onClose && (
        <div className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={onClose} />
      )}

      <aside role="navigation" aria-label="사이드바" className={`
        fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-[#202225] bg-[#2c2e35] transition-transform duration-200
        md:relative md:translate-x-0
        ${isOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        {/* 모바일 닫기 */}
        {onClose && (
          <button onClick={onClose} className="absolute right-2 top-2 rounded-lg p-2.5 text-zinc-500 hover:bg-zinc-800 hover:text-white md:hidden" aria-label="사이드바 닫기">
            <X size={18} />
          </button>
        )}

        {/* 헤더 — branding fetch 완료 전엔 미렌더 (default "Campfire" → 실제 로고 flash 방지).
            h-12 고정 + items-center로 상단 탭 높이와 정확히 맞춤. */}
        <div className="flex h-12 items-center border-b border-[#202225] px-4">
          {branding.loaded && <LogoRenderer branding={branding} />}
        </div>

        {/* 클래스 */}
        <div className="border-b border-[#202225] px-3 py-2">
          <h2 className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">클래스</h2>
          <ul className="mt-1 space-y-0.5">
            {isLoading && classes.length === 0 && (
              <li className="space-y-1 px-2">
                <div className="h-3 w-32 animate-pulse rounded bg-zinc-800" />
                <div className="h-3 w-24 animate-pulse rounded bg-zinc-800" />
              </li>
            )}
            {classes.map((cls) => (
              <li key={cls.classId}>
                <button
                  onClick={() => onClassSelect(cls.classId)}
                  className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-[13px] transition-colors ${
                    visualSelectedClassId === cls.classId
                      ? 'bg-zinc-700/60 text-white'
                      : 'text-zinc-400 hover:bg-[#35373c] hover:text-zinc-200'
                  }`}
                >
                  <ColorDot color={cls.colorPreset ?? null} />
                  <span className="truncate">{cls.className}</span>
                </button>
              </li>
            ))}
            {classes.length === 0 && (
              <li className="flex flex-col items-center py-4 text-zinc-600">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="mb-1.5 opacity-40"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
                <span className="text-[11px]">등록된 클래스가 없습니다</span>
              </li>
            )}
          </ul>
        </div>

        {/* 스크롤 영역 */}
        <div className="flex-1 overflow-y-auto">
          {/* 즐겨찾기 섹션 */}
          {selectedClassId && (
            <FavoritesSection
              favorites={favoriteChannels}
              renderChannel={(ch) => (
                <SortableChannelItem
                  ch={ch}
                  isActive={selectedChannelId === ch.id}
                  unread={effectiveUnread.get(ch.id) ?? 0}
                  threadReplyUnread={effectiveThreadUnread?.get(ch.id) ?? 0}
                  canManage={canCreateChannel}
                  isDraggable={true}
                  onSelect={() => onChannelSelect(ch)}
                  onSettings={() => setSettingsChannel(ch)}
                />
              )}
              onReorder={handleFavoritesReorder}
            />
          )}

          {/* 채널 섹션 */}
          <div className="px-2 py-2">
            <div className="flex items-center justify-between px-1 py-0.5">
              <button
                onClick={() => setChannelsCollapsed((v) => !v)}
                className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 hover:text-zinc-300"
              >
                {channelsCollapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
                <span>채널</span>
              </button>
              {canCreateChannel && (
                <button
                  onClick={() => setShowCreateModal(true)}
                  className="rounded p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300"
                  title="채널 만들기"
                  aria-label="채널 만들기"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 5v14M5 12h14"/></svg>
                </button>
              )}
            </div>

            {!channelsCollapsed && (() => {
              const allTextChannels = channels.filter((ch) => ch.type !== 'DM' && ch.type !== 'VOICE');
              const textChannels = allTextChannels.filter((ch) => !ch.isFavorited);

              function handleDragEnd(event: DragEndEvent) {
                const { active, over } = event;
                if (!over || active.id === over.id || !canCreateChannel) return;

                const oldIndex = textChannels.findIndex((ch) => ch.id === active.id);
                const newIndex = textChannels.findIndex((ch) => ch.id === over.id);
                if (oldIndex === -1 || newIndex === -1) return;

                // arrayMove로 순서 변경 후, 각 채널에 새 position 부여
                const reordered = arrayMove(textChannels, oldIndex, newIndex).map((ch, i) => ({
                  ...ch,
                  position: (i + 1) * 1000,
                }));
                onReorderChannels?.(reordered);
              }

              return (
              <DndContext
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
                sensors={sensors}
              >
                <SortableContext items={textChannels.map((ch) => ch.id)} strategy={verticalListSortingStrategy}>
                  <ul className="mt-1 space-y-px">
                    {textChannels.map((ch) => (
                      <SortableChannelItem
                        key={ch.id}
                        ch={ch}
                        isActive={selectedChannelId === ch.id}
                        unread={effectiveUnread.get(ch.id) ?? 0}
                        threadReplyUnread={effectiveThreadUnread?.get(ch.id) ?? 0}
                        canManage={canCreateChannel}
                        isDraggable={canCreateChannel}
                        onSelect={() => onChannelSelect(ch)}
                        onSettings={() => setSettingsChannel(ch)}
                      />
                    ))}
                  </ul>
                </SortableContext>
              </DndContext>
              );})()}
          </div>

          {/* 보이스 채널 섹션 */}
          {channels.some((ch) => ch.type === 'VOICE') && (
            <div className="px-2 py-2">
              <div className="flex items-center gap-1 px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                <span>🔊</span>
                <span>음성 채널</span>
              </div>
              <ul className="mt-1 space-y-px">
                {channels.filter((ch) => ch.type === 'VOICE').map((ch) => {
                  const isActive = voiceActiveChannelId === ch.id;
                  const pList = voiceParticipants?.get(ch.id) ?? [];
                  return (
                    <li key={ch.id} className="group/voice">
                      <div className="relative flex items-center">
                        <button
                          onClick={() => {
                            if (!isActive) onVoiceJoin?.(ch.id);
                            else onChannelSelect(ch);
                          }}
                          disabled={voiceIsConnecting}
                          className={`flex flex-1 items-center gap-1.5 rounded px-2 py-1.5 text-[13px] transition-colors disabled:opacity-50 ${
                            isActive
                              ? 'bg-green-900/30 text-green-400'
                              : 'text-zinc-500 hover:bg-[#35373c] hover:text-zinc-300'
                          } ${(canCreateChannel && !isActive) || isActive ? 'pr-7' : ''}`}
                        >
                          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0 opacity-60"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>
                          <span className="flex-1 text-left">{ch.name}</span>
                          {pList.length > 0 && (
                            <span className="text-[10px] text-zinc-600">{pList.length}</span>
                          )}
                        </button>
                        {canCreateChannel && !isActive && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setSettingsChannel(ch); }}
                            className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 opacity-0 transition-opacity hover:bg-zinc-700 hover:text-zinc-100 group-hover/voice:opacity-100"
                            title="채널 설정"
                            aria-label="채널 설정"
                          >
                            <Settings size={12} />
                          </button>
                        )}
                        {isActive && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onVoiceLeave?.(); }}
                            className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-500 transition-colors hover:bg-red-600/20 hover:text-red-400"
                            title="연결 끊기"
                            aria-label="연결 끊기"
                          >
                            <PhoneOff size={12} />
                          </button>
                        )}
                      </div>
                      {/* 참여자 목록 */}
                      {pList.length > 0 && (
                        <div className="ml-6 mt-0.5 space-y-1 pb-1.5">
                          {pList.map((p) => {
                            const audioState = voiceParticipantStates?.get(p.userId);
                            const isSpeaking = audioState?.isSpeaking ?? false;
                            const isMuted = audioState?.isMuted ?? false;
                            return (
                              <div key={p.userId} className="flex items-center gap-2 py-0.5 text-[11px] text-zinc-500">
                                <div className={`flex h-5 w-5 items-center justify-center rounded-full text-[8px] font-bold text-white shrink-0 ${
                                  isSpeaking ? 'bg-green-600 ring-2 ring-green-400/40' : 'bg-zinc-600'
                                }`}>
                                  {p.userName?.charAt(0) ?? '?'}
                                </div>
                                <span className={`flex-1 truncate ${isSpeaking ? 'text-zinc-300' : ''}`}>{p.userName}</span>
                                {isMuted && (
                                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0 text-red-400" aria-label="뮤트">
                                    <line x1="1" y1="1" x2="23" y2="23" />
                                    <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
                                    <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2c0 .76-.13 1.49-.35 2.17" />
                                    <line x1="12" x2="12" y1="19" y2="22" />
                                  </svg>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* DM 섹션 — 1건 이상일 때만 표시 */}
          {dmList.length > 0 && (
            <div className="px-2 py-2">
              <button
                onClick={() => setDmCollapsed((v) => !v)}
                className="flex w-full items-center gap-1 px-1 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500 hover:text-zinc-300"
              >
                {dmCollapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
                <span>다이렉트 메시지</span>
              </button>

              {!dmCollapsed && (
                <ul className="mt-1 space-y-1.5">
                  {sortedDmList.map((dm) => {
                    const dmUnread = effectiveUnread.get(dm.channelId) ?? 0;
                    const hasDmUnread = dmUnread > 0 && selectedChannelId !== dm.channelId;
                    return (
                    <li key={dm.channelId} className="group/dm relative">
                      {hasDmUnread && (
                        <div className="absolute -left-1 top-1/2 h-2.5 w-1 -translate-y-1/2 rounded-r bg-white transition-all duration-200" />
                      )}
                      <button
                        onClick={() => onDmSelect?.(dm.channelId, dm.otherUser.name)}
                        className={`flex w-full items-center gap-2 rounded px-2 py-1 text-[13px] text-left transition-all duration-150 ${
                          selectedChannelId === dm.channelId
                            ? 'bg-[#3a3c42] text-white'
                            : hasDmUnread
                              ? 'font-semibold text-white hover:bg-[#35373c]'
                              : 'text-zinc-500 hover:bg-[#35373c] hover:text-zinc-300'
                        }`}
                      >
                        <AvatarWithStatus userId={dm.otherUser.id} name={dm.otherUser.name} avatarUrl={dm.otherUser.avatarUrl} status={getUserStatus?.(dm.otherUser.id)} size="xs" />
                        <span className="flex-1 truncate">{dm.otherUser.name}</span>
                        {hasDmUnread && (
                          <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#f04747] px-1.5 text-[10px] font-bold leading-none text-white group-hover/dm:invisible">
                            {dmUnread > 99 ? '99+' : dmUnread}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setHideDmTarget({ channelId: dm.channelId, userName: dm.otherUser.name }); }}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 opacity-0 transition-opacity hover:bg-zinc-700 hover:text-zinc-100 group-hover/dm:opacity-100"
                        title="대화 숨기기"
                        aria-label="대화 숨기기"
                      >
                        <X size={12} />
                      </button>
                    </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>

        {/* 사용자 영역 */}
        <UserPanel
          selectedClassId={selectedClassId}
          enrollmentRole={classes.find((c) => c.classId === selectedClassId)?.role}
          onOpenClassSettings={() => setShowClassSettings(true)}
        />
      </aside>

      {/* 클래스 설정 모달 */}
      {showClassSettings && selectedClassId && (
        <ClassSettingsModal
          classId={selectedClassId}
          initialTab={initialSettingsTab}
          onClose={() => { setShowClassSettings(false); setInitialSettingsTab(undefined); }}
        />
      )}

      {/* 채널 생성 모달 */}
      <CreateChannelModal
        isOpen={showCreateModal}
        classId={selectedClassId ?? ''}
        onClose={() => setShowCreateModal(false)}
        onCreate={(input) => {
          onCreateChannel?.(input);
          setShowCreateModal(false);
        }}
      />

      {/* 채널 설정 모달 */}
      {settingsChannel && (
        <ChannelSettingsModal
          isOpen={true}
          channelId={settingsChannel.id}
          channelName={settingsChannel.name}
          channelDescription={settingsChannel.description}
          channelType={settingsChannel.type}
          isPrivate={settingsChannel.isPrivate ?? false}
          onClose={() => setSettingsChannel(null)}
          onUpdate={(id, name, desc) => { onUpdateChannel?.(id, name, desc); setSettingsChannel(null); }}
          onDelete={(id) => { onDeleteChannel?.(id); setSettingsChannel(null); }}
        />
      )}

      {/* DM 숨기기 확인 모달 */}
      {hideDmTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50"
          onClick={() => !hidingDm && setHideDmTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-lg bg-zinc-900 p-6 text-zinc-200 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-semibold">대화를 사이드바에서 숨길까요?</h3>
            <p className="mt-2 text-sm text-zinc-400">
              <span className="font-medium text-zinc-300">{hideDmTarget.userName}</span>님과의 대화를 사이드바에서 숨깁니다.
              메시지는 보존되며, 새 메시지가 오면 다시 나타납니다.
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setHideDmTarget(null)}
                disabled={hidingDm}
                className="rounded px-3 py-1.5 text-sm text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                onClick={handleHideDm}
                disabled={hidingDm}
                className="rounded bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {hidingDm ? '숨기는 중...' : '숨기기'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
});

function UserPanel({
  selectedClassId,
  enrollmentRole,
  onOpenClassSettings,
}: {
  selectedClassId: string | null;
  enrollmentRole: string | undefined;
  onOpenClassSettings: () => void;
}) {
  const { data: session, status: sessionStatus } = useSession();
  const [resolvedName, setResolvedName] = useState<string | null>(null);
  const [resolvedAvatarUrl, setResolvedAvatarUrl] = useState<string | null>(null);
  const userName = resolvedName ?? session?.user?.name ?? '';
  const userId = session?.user?.id ?? '';
  const isLoading = sessionStatus === 'loading' || (!resolvedName && !session?.user?.name);
  const [showPopup, setShowPopup] = useState(false);
  const [showProfileSettings, setShowProfileSettings] = useState(false);
  const [userStatus, setUserStatus] = useState('online');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusEmoji, setStatusEmoji] = useState<string | null>(null);

  // 초기 상태 + 이름 로드
  useEffect(() => {
    fetch('/api/v1/users/me')
      .then((r) => r.ok ? r.json() : null)
      .then((json) => {
        if (json?.data) {
          setResolvedName(json.data.name ?? null);
          setResolvedAvatarUrl(json.data.avatarUrl ?? null);
          setUserStatus(json.data.status?.toLowerCase() ?? 'online');
          setStatusMessage(json.data.statusMessage ?? null);
          setStatusEmoji(json.data.statusEmoji ?? null);
        }
      })
      .catch(() => {});
  }, []);

  // user-status-change CustomEvent 구독 — auto-IDLE / 다른 컴포넌트의 status 변경을 본인 프로필 영역에 즉시 반영.
  // AppShell의 useAutoIdle이 5분 무활동 시 dispatch하는 이벤트를 잡아 본인 dot 색을 갱신한다.
  // 없으면 본인 화면에선 자기 IDLE 전환이 보이지 않음 (Phase 1 도입 후 발견된 버그).
  useEffect(() => {
    function handleStatusEvent(e: Event) {
      const detail = (e as CustomEvent).detail as { status?: string; statusMessage?: string | null; statusEmoji?: string | null } | undefined;
      if (typeof detail?.status === 'string') {
        setUserStatus(detail.status.toLowerCase());
      }
      if (detail && 'statusMessage' in detail) {
        setStatusMessage(detail.statusMessage ?? null);
      }
      if (detail && 'statusEmoji' in detail) {
        setStatusEmoji(detail.statusEmoji ?? null);
      }
    }
    window.addEventListener('user-status-change', handleStatusEvent);
    return () => window.removeEventListener('user-status-change', handleStatusEvent);
  }, []);

  function handleStatusChange(status: string) {
    const s = status.toLowerCase();
    setUserStatus(s);
    fetch('/api/v1/users/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    }).catch(() => {});
    // 소켓으로 실시간 전파
    window.dispatchEvent(new CustomEvent('user-status-change', { detail: { status: status.toUpperCase() } }));
  }

  function handleCustomStatus(message: string | null, emoji: string | null, expiresAt: string | null) {
    setStatusMessage(message);
    setStatusEmoji(emoji);
    fetch('/api/v1/users/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ statusMessage: message, statusEmoji: emoji, statusExpiresAt: expiresAt }),
    }).catch(() => {});
    window.dispatchEvent(new CustomEvent('user-status-change', {
      detail: { statusMessage: message, statusEmoji: emoji },
    }));
  }

  const panelRef = useRef<HTMLDivElement>(null);
  const [anchorRect, setAnchorRect] = useState<{ left: number; bottom: number } | null>(null);

  function handleTogglePopup() {
    if (!showPopup && panelRef.current) {
      const rect = panelRef.current.getBoundingClientRect();
      setAnchorRect({ left: rect.left, bottom: rect.top });
    }
    setShowPopup((v) => !v);
  }

  if (isLoading) {
    return (
      <div className="border-t border-[#202225] bg-[#232428] p-3">
        <div className="flex items-center gap-2 px-1 py-0.5">
          <div className="h-7 w-7 animate-pulse rounded-full bg-zinc-700" />
          <div className="flex-1 min-w-0">
            <div className="h-3.5 w-20 animate-pulse rounded bg-zinc-700" />
            <div className="mt-1 h-2.5 w-14 animate-pulse rounded bg-zinc-800" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={panelRef} className="border-t border-[#202225] bg-[#232428] p-3">
      <div className="flex items-center">
        <button
          onClick={handleTogglePopup}
          className="flex flex-1 min-w-0 items-center gap-2 rounded-md px-1 py-0.5 hover:bg-[#35373c]"
        >
          <AvatarWithStatus userId={userId || undefined} name={userName} avatarUrl={resolvedAvatarUrl} status={userStatus} size="sm" showStatus={userStatus !== 'offline'} />
          <div className="flex-1 min-w-0 text-left">
            <div className="truncate text-[13px] font-medium text-zinc-200">{userName}</div>
            <div className="truncate text-[10px] text-zinc-500">
              {statusMessage ? (
                <>{statusEmoji && <span className="mr-0.5">{statusEmoji}</span>}{statusMessage}</>
              ) : (
                userStatus === 'idle' ? '자리비움' : userStatus === 'dnd' ? '방해금지' : userStatus === 'invisible' ? '오프라인으로 표시' : '온라인'
              )}
            </div>
          </div>
        </button>
        {selectedClassId && canEditClassSettings(enrollmentRole, session?.user?.role === 'ADMIN') && (
          <button
            onClick={onOpenClassSettings}
            className="ml-1 rounded p-2 text-zinc-400 hover:bg-zinc-800 hover:text-white"
            title="클래스 설정"
            aria-label="클래스 설정 열기"
          >
            <Settings size={16} />
          </button>
        )}
      </div>

      {showPopup && (
        <UserStatusPopup
          userId={userId}
          userName={userName}
          userAvatarUrl={resolvedAvatarUrl}
          currentStatus={userStatus}
          statusMessage={statusMessage}
          statusEmoji={statusEmoji}
          anchorRect={anchorRect}
          onClose={() => setShowPopup(false)}
          onStatusChange={handleStatusChange}
          onCustomStatus={handleCustomStatus}
          onOpenProfileSettings={() => setShowProfileSettings(true)}
        />
      )}

      {showProfileSettings && createPortal(
        <ProfileSettingsModal
          userId={userId}
          userName={userName}
          userEmail={session?.user?.email ?? ''}
          userRole={session?.user?.role ?? ''}
          userAvatarUrl={resolvedAvatarUrl}
          isOpen={true}
          onClose={() => setShowProfileSettings(false)}
          onUpdateProfile={() => window.location.reload()}
        />,
        document.body,
      )}
    </div>
  );
}

const SortableChannelItem = memo(function SortableChannelItem({
  ch, isActive, unread, threadReplyUnread, canManage, isDraggable, onSelect, onSettings,
}: {
  ch: ChannelDto;
  isActive: boolean;
  unread: number;
  threadReplyUnread: number;
  canManage: boolean;
  isDraggable: boolean;
  onSelect: () => void;
  onSettings: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: ch.id,
    disabled: !isDraggable,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  const Icon = ch.isPrivate ? Lock : ch.type === 'ANNOUNCEMENT' ? Megaphone : Hash;
  const hasUnread = unread > 0 && !isActive;

  return (
    <li ref={setNodeRef} style={style} className="group/ch relative" {...attributes} {...(isDraggable ? listeners : {})}>
      {isActive && (
        <div className="absolute -left-1 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r bg-white transition-all duration-200" />
      )}
      {hasUnread && !isActive && (
        <div className="absolute -left-1 top-1/2 h-2.5 w-1 -translate-y-1/2 rounded-r bg-white transition-all duration-200" />
      )}
      <div className="relative flex items-center">
        <button
          onClick={onSelect}
          className={`flex flex-1 items-center gap-1.5 rounded px-2 py-1.5 text-[13px] transition-all duration-150 ${
            isActive
              ? 'bg-[#3a3c42] text-white'
              : hasUnread
                ? 'font-semibold text-white hover:bg-[#35373c]'
                : 'text-zinc-500 hover:bg-[#35373c] hover:text-zinc-300'
          } ${isDraggable ? 'cursor-grab active:cursor-grabbing' : ''}`}
        >
          <Icon size={15} className="flex-shrink-0 opacity-60" />
          <span className="flex-1 truncate text-left">{ch.name}</span>
          {threadReplyUnread > 0 && !isActive && (
            <span className={`h-1.5 w-1.5 rounded-full bg-orange-500 flex-shrink-0 ${canManage ? 'group-hover/ch:invisible' : ''}`} title={`스레드 답글 ${threadReplyUnread}개`} />
          )}
          {hasUnread && (
            <span className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#f04747] px-1.5 text-[10px] font-bold leading-none text-white ${canManage ? 'group-hover/ch:invisible' : ''}`}>
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </button>
        {canManage && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onSettings(); }}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 opacity-0 transition-opacity hover:bg-zinc-700 hover:text-zinc-100 group-hover/ch:opacity-100"
            title="채널 설정"
            aria-label="채널 설정"
          >
            <Settings size={12} />
          </button>
        )}
      </div>
    </li>
  );
});
