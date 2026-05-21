'use client';

import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { Hash, Megaphone, ChevronDown, ChevronRight, X, PhoneOff, Lock, Settings } from 'lucide-react';
import { DndContext, closestCorners, type DragEndEvent, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { useSortable, arrayMove } from '@dnd-kit/sortable';
import { useChannelCategories } from '@/features/chat/hooks/useChannelCategories';
import { ChannelCategorySection } from '@/features/chat/components/ChannelCategorySection';
import { ChannelCategoryCreateButton } from '@/features/chat/components/ChannelCategoryCreateButton';
import { getCollapsedCategories, setCollapsedCategories } from '@/features/chat/lib/category-collapse-storage';
import { CSS } from '@dnd-kit/utilities';
import { FavoritesSection } from '../FavoritesSection';
import { CreateChannelModal } from '@/components/ui/CreateChannelModal';
import { ChannelSettingsModal } from '@/components/ui/ChannelSettingsModal';
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';
import type { ChannelDto } from '@campfire/shared';
import { isManagementRole } from '@campfire/shared';

// notificationsLoaded=false일 때 effectiveUnread로 쓰는 stable empty Map (재렌더 트리거 방지).
const EMPTY_UNREAD_MAP = new Map<string, number>();

interface DmConversation {
  channelId: string;
  otherUser: { id: string; name: string; avatarUrl?: string | null };
  lastMessage: { content: string; createdAt: string } | null;
  lastMessageAt: string;
}

interface ChatSidebarProps {
  selectedClassId: string | null;
  channels: ChannelDto[];
  selectedChannelId: string | null;
  unreadCounts: Map<string, number>;
  threadReplyUnreadByChannel?: Map<string, number>;
  /** unread + thread notification fetch 완료 여부. false면 badge 미렌더로 0→N flash 차단. */
  notificationsLoaded?: boolean;
  userRole?: string;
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
  getUserStatus?: (userId: string) => string;
}

export const ChatSidebar = memo(function ChatSidebar({
  selectedClassId,
  channels,
  selectedChannelId,
  unreadCounts,
  threadReplyUnreadByChannel,
  notificationsLoaded,
  userRole,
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
  getUserStatus,
}: ChatSidebarProps) {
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
        console.error('[ChatSidebar] DM hide failed', await res.text());
      }
    } catch (err) {
      console.error('[ChatSidebar] DM hide network error', err);
    } finally {
      setHidingDm(false);
      setHideDmTarget(null);
    }
  }, [hideDmTarget]);

  const [channelsCollapsed, setChannelsCollapsed] = useState(false);
  const [dmCollapsed, setDmCollapsed] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [settingsChannel, setSettingsChannel] = useState<ChannelDto | null>(null);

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
        console.error('[ChatSidebar] favorites reorder failed', (json as { error?: { message?: string } })?.error?.message);
        return;
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('campfire:channels:refetch'));
      }
    } catch (err) {
      console.error('[ChatSidebar] favorites reorder network error', err);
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

          {!channelsCollapsed && (
            <ChannelSectionBody
              classId={selectedClassId ?? ''}
              channels={channels}
              selectedChannelId={selectedChannelId}
              effectiveUnread={effectiveUnread}
              effectiveThreadUnread={effectiveThreadUnread}
              canCreateChannel={canCreateChannel}
              sensors={sensors}
              onChannelSelect={onChannelSelect}
              setSettingsChannel={setSettingsChannel}
              onReorderChannels={onReorderChannels}
            />
          )}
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


// Extracted to a real component so hooks (useChannelCategories, useState) are valid.
const ChannelSectionBody = memo(function ChannelSectionBody({
  classId,
  channels,
  selectedChannelId,
  effectiveUnread,
  effectiveThreadUnread,
  canCreateChannel,
  sensors,
  onChannelSelect,
  setSettingsChannel,
  onReorderChannels,
}: {
  classId: string;
  channels: ChannelDto[];
  selectedChannelId: string | null;
  effectiveUnread: Map<string, number>;
  effectiveThreadUnread: Map<string, number> | undefined;
  canCreateChannel: boolean;
  sensors: ReturnType<typeof useSensors>;
  onChannelSelect: (ch: ChannelDto) => void;
  setSettingsChannel: (ch: ChannelDto) => void;
  onReorderChannels: ((reorderedChannels: ChannelDto[]) => void) | undefined;
}) {
  const { data: categoriesData } = useChannelCategories(classId);
  const categories = categoriesData?.categories ?? [];

  const [collapsedIds, setCollapsedIdsState] = useState<Set<string>>(() =>
    getCollapsedCategories(classId),
  );
  const toggleCollapse = (categoryId: string) => {
    setCollapsedIdsState((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      setCollapsedCategories(classId, next);
      return next;
    });
  };

  const allTextChannels = channels.filter((ch) => ch.type !== 'DM' && ch.type !== 'VOICE');
  const textChannels = allTextChannels.filter((ch) => !ch.isFavorited);

  const channelsByCategory = useMemo(() => {
    const groups = new Map<string | null, ChannelDto[]>();
    groups.set(null, []);
    for (const cat of categories) groups.set(cat.id, []);

    for (const ch of textChannels) {
      const cid = ch.categoryId ?? null;
      const existingGroup = groups.get(cid);
      if (existingGroup) {
        existingGroup.push(ch);
      } else {
        // Category doesn't exist (race condition) → fallback to "기본"
        groups.get(null)!.push(ch);
      }
    }

    // sort each group by position
    for (const list of groups.values()) {
      list.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    }
    return groups;
  }, [textChannels, categories]);

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id || !canCreateChannel) return;

    function findContainer(id: string | number): string | null | undefined {
      if (id === '__default__') return null;
      for (const cat of categories) {
        if (cat.id === id) return cat.id;
      }
      for (const [catId, list] of channelsByCategory) {
        if (list.some((c) => c.id === id)) return catId;
      }
      return undefined;
    }

    const activeContainer = findContainer(active.id);
    const overContainer = findContainer(over.id);
    if (activeContainer === undefined || overContainer === undefined) return;

    if (activeContainer === overContainer) {
      // Same category — existing reorder logic
      const list = channelsByCategory.get(activeContainer) ?? [];
      const oldIndex = list.findIndex((c) => c.id === active.id);
      const newIndex = list.findIndex((c) => c.id === over.id);
      if (oldIndex === -1 || newIndex === -1) return;
      const reordered = arrayMove(list, oldIndex, newIndex).map((c, i) => ({
        ...c,
        position: (i + 1) * 1000,
      }));
      onReorderChannels?.(reordered);
    } else {
      // Cross-category move
      const targetList = channelsByCategory.get(overContainer) ?? [];
      const overIndex = targetList.findIndex((c) => c.id === over.id);
      const activeChannel = textChannels.find((c) => c.id === active.id);
      if (!activeChannel) return;

      const newTargetList = [...targetList];
      if (overIndex === -1) {
        newTargetList.push(activeChannel);
      } else {
        newTargetList.splice(overIndex, 0, activeChannel);
      }
      const reorderedTarget = newTargetList.map((c, i) => ({
        ...c,
        categoryId: overContainer,
        position: (i + 1) * 1000,
      }));

      // Re-position the source category (active removed)
      const sourceList = (channelsByCategory.get(activeContainer) ?? []).filter((c) => c.id !== active.id);
      const reorderedSource = sourceList.map((c, i) => ({
        ...c,
        position: (i + 1) * 1000,
      }));

      onReorderChannels?.([...reorderedSource, ...reorderedTarget]);
    }
  }

  return (
    <DndContext
      collisionDetection={closestCorners}
      onDragEnd={handleDragEnd}
      sensors={sensors}
    >
      {/* "기본" section (categoryId=null), no header */}
      <ChannelCategorySection
        classId={classId}
        category={null}
        channels={channelsByCategory.get(null) ?? []}
        collapsed={false}
        canEdit={canCreateChannel}
        onToggle={() => {}}
        renderChannel={(ch) => (
          <SortableChannelItem
            key={ch.id}
            ch={ch as ChannelDto}
            isActive={selectedChannelId === ch.id}
            unread={effectiveUnread.get(ch.id) ?? 0}
            threadReplyUnread={effectiveThreadUnread?.get(ch.id) ?? 0}
            canManage={canCreateChannel}
            isDraggable={canCreateChannel}
            onSelect={() => onChannelSelect(ch as ChannelDto)}
            onSettings={() => setSettingsChannel(ch as ChannelDto)}
          />
        )}
      />

      {/* Named category sections */}
      {categories.map((cat) => (
        <ChannelCategorySection
          key={cat.id}
          classId={classId}
          category={cat}
          channels={channelsByCategory.get(cat.id) ?? []}
          collapsed={collapsedIds.has(cat.id)}
          canEdit={canCreateChannel}
          onToggle={() => toggleCollapse(cat.id)}
          renderChannel={(ch) => (
            <SortableChannelItem
              key={ch.id}
              ch={ch as ChannelDto}
              isActive={selectedChannelId === ch.id}
              unread={effectiveUnread.get(ch.id) ?? 0}
              threadReplyUnread={effectiveThreadUnread?.get(ch.id) ?? 0}
              canManage={canCreateChannel}
              isDraggable={canCreateChannel}
              onSelect={() => onChannelSelect(ch as ChannelDto)}
              onSettings={() => setSettingsChannel(ch as ChannelDto)}
            />
          )}
        />
      ))}

      {/* Create category button (instructor+ only) */}
      {canCreateChannel && <ChannelCategoryCreateButton classId={classId} />}
    </DndContext>
  );
});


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
