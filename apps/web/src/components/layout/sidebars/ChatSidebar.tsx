'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Hash, Megaphone, ChevronDown, ChevronRight, X, PhoneOff, Lock, Settings, FolderPlus, Plus, BellOff } from 'lucide-react';
import { safeSessionStorage } from '@/lib/storage';
import { DndContext, DragOverlay, closestCorners, type DragEndEvent, type DragStartEvent, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { useSortable, arrayMove, SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useChannelCategories } from '@/features/chat/hooks/useChannelCategories';
import { useCreateChannelCategory } from '@/features/chat/hooks/useCreateChannelCategory';
import { useToast } from '@/components/ui/Toast';
import { ChannelCategorySection } from '@/features/chat/components/ChannelCategorySection';
import { getCollapsedCategories, setCollapsedCategories } from '@/features/chat/lib/category-collapse-storage';
import { CSS } from '@dnd-kit/utilities';
import { FavoritesSection } from '../FavoritesSection';
import { LectureEntry } from './LectureEntry';
import { CreateChannelModal } from '@/components/ui/CreateChannelModal';
import { ChannelSettingsModal } from '@/components/ui/ChannelSettingsModal';
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';
import type { ChannelDto } from '@campfire/shared';
import { isManagementRole } from '@campfire/shared';
import { isChannelMuted } from '@/lib/notification-settings';
import { useUnreadJump } from './useUnreadJump';

// notificationsLoaded=false일 때 effectiveUnread로 쓰는 stable empty Map (재렌더 트리거 방지).
const EMPTY_UNREAD_MAP = new Map<string, number>();
const EMPTY_HASUNREAD_MAP = new Map<string, boolean>();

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
  /** 채널별 멘션 카운트(빨강 배지용). DM은 메시지 전수. */
  unreadCounts: Map<string, number>;
  /** 채널별 안읽음 여부(흰/볼드용) — 멘션과 무관하게 안읽은 메시지 존재 시 true. */
  hasUnreadByChannel: Map<string, boolean>;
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
    categoryId: string | null;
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
  hasUnreadByChannel,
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
  const effectiveHasUnread = ready ? hasUnreadByChannel : EMPTY_HASUNREAD_MAP;
  const effectiveThreadUnread = ready ? threadReplyUnreadByChannel : undefined;
  // unread 우선 정렬 — unread 있는 DM이 최상단, 그 안에서 lastMessageAt desc
  const sortedDmList = useMemo(() => [...dmList].sort((a, b) => {
    const aUnread = (effectiveUnread.get(a.channelId) ?? 0) > 0 ? 1 : 0;
    const bUnread = (effectiveUnread.get(b.channelId) ?? 0) > 0 ? 1 : 0;
    if (aUnread !== bUnread) return bUnread - aUnread;
    return new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime();
  }), [dmList, effectiveUnread]);

  // DM hide (사이드바에서 숨기기) — A 정책 — 본인만 hide. x 버튼 클릭 시 즉시 숨김(확인 모달 없음).
  // spec: docs/superpowers/specs/2026-05-08-dm-leave-design.md
  const handleHideDm = useCallback(async (channelId: string) => {
    try {
      const res = await fetch(`/api/v1/dm/${channelId}`, { method: 'DELETE' });
      if (res.ok) {
        setDmList((prev) => prev.filter((d) => d.channelId !== channelId));
        window.dispatchEvent(new Event('dm-list-refresh'));
      } else {
        console.error('[ChatSidebar] DM hide failed', await res.text());
      }
    } catch (err) {
      console.error('[ChatSidebar] DM hide network error', err);
    }
  }, []);

  const { toast } = useToast();
  const creatingDmRef = useRef(false);

  const [dmCollapsed, setDmCollapsed] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [settingsChannel, setSettingsChannel] = useState<ChannelDto | null>(null);

  // 새 DM 시작 — 멤버 검색 인라인 UI
  const [showDmSearch, setShowDmSearch] = useState(false);
  const [dmSearchQuery, setDmSearchQuery] = useState('');
  const [dmSearchResults, setDmSearchResults] = useState<{ id: string; name: string; avatarUrl?: string | null }[]>([]);
  const [dmSearchLoading, setDmSearchLoading] = useState(false);

  useEffect(() => {
    if (!showDmSearch || !selectedClassId) { setDmSearchResults([]); return; }
    const trimmed = dmSearchQuery.trim();
    setDmSearchLoading(true);
    const controller = new AbortController();
    fetch(`/api/v1/users/search?q=${encodeURIComponent(trimmed)}&classId=${selectedClassId}`, { signal: controller.signal })
      .then((r) => r.ok ? r.json() : null)
      .then((json) => {
        if (json?.data) setDmSearchResults(json.data as { id: string; name: string; avatarUrl?: string | null }[]);
      })
      .catch(() => {})
      .finally(() => setDmSearchLoading(false));
    return () => controller.abort();
  }, [dmSearchQuery, showDmSearch, selectedClassId]);

  const handleStartDm = useCallback(async (targetUserId: string, targetUserName: string) => {
    if (creatingDmRef.current) return;
    creatingDmRef.current = true;
    setShowDmSearch(false);
    setDmSearchQuery('');
    try {
      const res = await fetch('/api/v1/dm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUserId }),
      });
      if (res.ok) {
        const json = await res.json() as { data: { channelId: string; otherUser: { name: string } } };
        onDmSelect?.(json.data.channelId, json.data.otherUser.name ?? targetUserName);
        window.dispatchEvent(new Event('dm-list-refresh'));
      } else {
        toast('대화를 시작할 수 없습니다', 'error');
      }
    } catch {
      toast('대화를 시작할 수 없습니다', 'error');
    } finally {
      creatingDmRef.current = false;
    }
  }, [onDmSelect, toast]);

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

  // 스크롤 위치 보존 — 클래스 단위로 sessionStorage에 마지막 scrollTop 기록.
  // 채널 클릭 → ChatPanel 진입 → 다시 사이드바 보면 이전 위치 복귀.
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const { hasAbove, hasBelow, jumpUp, jumpDown } = useUnreadJump(scrollRef);
  const scrollKey = selectedClassId ? `campfire:sidebar-scroll:${selectedClassId}` : null;
  useEffect(() => {
    if (!scrollKey || !scrollRef.current) return;
    const saved = (() => {
      try { return parseInt(safeSessionStorage.getItem(scrollKey) ?? '0', 10) || 0; } catch { return 0; }
    })();
    scrollRef.current.scrollTop = saved;
    const el = scrollRef.current;
    function onScroll() {
      try { safeSessionStorage.setItem(scrollKey!, String(el.scrollTop)); } catch { /* private mode */ }
    }
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => { el.removeEventListener('scroll', onScroll); };
  }, [scrollKey]);

  return (
    <>
      {/* 스크롤 영역 + 안읽음 점프 버튼 */}
      <div className="relative flex-1 min-h-0">
        {hasAbove && (
          <button
            type="button"
            onClick={jumpUp}
            className="absolute left-1/2 top-2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#f04747] px-3 py-1 text-[11px] font-semibold text-white shadow-lg transition-colors hover:bg-[#d83c3c]"
          >
            ↑ 읽지 않은 항목 더 보기
          </button>
        )}
        <div ref={scrollRef} className="h-full overflow-y-auto">
        {/* 강의 entry (사이드바 최상단 — 일반 채널과 구분되는 디자인) */}
        {selectedClassId && <LectureEntry classId={selectedClassId} />}

        {/* 즐겨찾기 섹션 */}
        {selectedClassId && (
          <FavoritesSection
            favorites={favoriteChannels}
            renderChannel={(ch) => (
              <SortableChannelItem
                ch={ch}
                isActive={selectedChannelId === ch.id}
                unread={effectiveUnread.get(ch.id) ?? 0}
                hasUnread={effectiveHasUnread.get(ch.id) ?? false}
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

        {/* 채널 섹션 — ChannelSectionBody가 상단 [+ 채널] [+ 카테고리] 액션을 통합 렌더 */}
        <div className="px-2 py-2">
          <ChannelSectionBody
            classId={selectedClassId ?? ''}
            channels={channels}
            selectedChannelId={selectedChannelId}
            effectiveUnread={effectiveUnread}
            effectiveHasUnread={effectiveHasUnread}
            effectiveThreadUnread={effectiveThreadUnread}
            canCreateChannel={canCreateChannel}
            sensors={sensors}
            onChannelSelect={onChannelSelect}
            setSettingsChannel={setSettingsChannel}
            onReorderChannels={onReorderChannels}
            onOpenCreateChannelModal={() => setShowCreateModal(true)}
          />
        </div>

        {/* 보이스 채널 섹션 */}
        {channels.some((ch) => ch.type === 'VOICE') && (
          <div className="px-2 py-2">
            <div className="flex items-center gap-1 px-1 py-0.5 text-[12px] font-semibold uppercase tracking-wider text-zinc-400">
              <span>🔊</span>
              <span>화상 채널</span>
            </div>
            <ul className="mt-1 space-y-px">
              {channels.filter((ch) => ch.type === 'VOICE').map((ch) => {
                const isActive = voiceActiveChannelId === ch.id;
                const pList = voiceParticipants?.get(ch.id) ?? [];
                // unread 억제는 채팅을 보고 있는 채널(selectedChannelId) 기준 — 읽음 처리가 그때 발생.
                // 통화 참가(isActive·녹색)와는 별개. 일반 텍스트 채널과 동일하게 볼드/배지 표시.
                const isViewing = selectedChannelId === ch.id;
                const vHasUnread = (effectiveHasUnread.get(ch.id) ?? false) && !isViewing;
                const vMention = effectiveUnread.get(ch.id) ?? 0;
                const showVoiceBadge = vMention > 0 && !isViewing;
                return (
                  <li key={ch.id} className="group/voice relative" data-unread-jump={vHasUnread ? '' : undefined}>
                    <div className="relative flex items-center">
                      {vHasUnread && !isActive && (
                        <div className="absolute -left-1 top-1/2 h-2.5 w-1 -translate-y-1/2 rounded-r bg-white transition-all duration-200" />
                      )}
                      <button
                        onClick={() => {
                          if (!isActive) onVoiceJoin?.(ch.id);
                          else onChannelSelect(ch);
                        }}
                        disabled={voiceIsConnecting}
                        className={`flex flex-1 items-center gap-1.5 rounded px-2 py-1.5 text-[13px] transition-colors disabled:opacity-50 ${
                          isActive
                            ? 'bg-green-900/30 text-green-400'
                            : vHasUnread
                              ? 'font-semibold text-white hover:bg-[#35373c]'
                              : 'text-zinc-500 hover:bg-[#35373c] hover:text-zinc-300'
                        } ${(canCreateChannel && !isActive) || isActive ? 'pr-7' : ''}`}
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0 opacity-60"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>
                        <span className="flex-1 text-left">{ch.name}</span>
                        {showVoiceBadge && (
                          <span className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#f04747] px-1.5 text-[10px] font-bold leading-none text-white ${canCreateChannel ? 'group-hover/voice:invisible' : ''}`}>
                            {vMention > 99 ? '99+' : vMention}
                          </span>
                        )}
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

        {/* DM 섹션 — 항상 헤더 표시 (빈 목록이어도 새 DM 시작 가능) */}
        {selectedClassId && (
          <div className="px-2 py-2">
            <div className="flex items-center gap-1 px-1 py-0.5">
              <button
                onClick={() => setDmCollapsed((v) => !v)}
                className="flex flex-1 items-center gap-1 text-[12px] font-semibold uppercase tracking-wider text-zinc-400 hover:text-zinc-200"
              >
                <span>다이렉트 메시지</span>
                {dmCollapsed ? <ChevronRight size={10} /> : <ChevronDown size={10} />}
              </button>
              <button
                type="button"
                onClick={() => { setShowDmSearch((v) => !v); setDmSearchQuery(''); }}
                className="rounded p-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300"
                title="새 메시지"
                aria-label="새 메시지"
              >
                <Plus size={11} />
              </button>
            </div>

            {showDmSearch && (
              <div className="mt-1 px-1">
                <input
                  autoFocus
                  value={dmSearchQuery}
                  onChange={(e) => setDmSearchQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Escape') { setShowDmSearch(false); setDmSearchQuery(''); } }}
                  placeholder="멤버 이름 검색..."
                  className="w-full rounded bg-zinc-800 px-2 py-1 text-[12px] text-zinc-200 outline-none ring-1 ring-orange-500/50 placeholder:text-zinc-600"
                />
                {dmSearchLoading && (
                  <div className="mt-1 px-1 text-[11px] text-zinc-600">검색 중...</div>
                )}
                {!dmSearchLoading && dmSearchResults.length > 0 && (
                  <ul className="mt-1 max-h-40 overflow-y-auto space-y-px rounded border border-zinc-700 bg-zinc-900 py-1">
                    {dmSearchResults.map((u) => (
                      <li key={u.id}>
                        <button
                          type="button"
                          onClick={() => void handleStartDm(u.id, u.name)}
                          className="flex w-full items-center gap-2 px-2 py-1 text-[12px] text-zinc-300 hover:bg-zinc-700 hover:text-white"
                        >
                          <AvatarWithStatus userId={u.id} name={u.name} avatarUrl={u.avatarUrl} size="xs" />
                          <span className="truncate">{u.name}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {!dmSearchLoading && dmSearchQuery.trim() && dmSearchResults.length === 0 && (
                  <div className="mt-1 px-1 text-[11px] text-zinc-600">결과 없음</div>
                )}
              </div>
            )}

            {!dmCollapsed && dmList.length > 0 && (
              <ul className="mt-1 space-y-1.5">
                {sortedDmList.map((dm) => {
                  const dmUnread = effectiveUnread.get(dm.channelId) ?? 0;
                  const hasDmUnread = dmUnread > 0 && selectedChannelId !== dm.channelId;
                  return (
                  <li key={dm.channelId} className="group/dm relative" data-unread-jump={hasDmUnread ? '' : undefined}>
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
                      onClick={(e) => { e.stopPropagation(); void handleHideDm(dm.channelId); }}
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

        </div>   {/* end scroll div */}
        {hasBelow && (
          <button
            type="button"
            onClick={jumpDown}
            className="absolute left-1/2 bottom-2 z-20 -translate-x-1/2 whitespace-nowrap rounded-full bg-[#f04747] px-3 py-1 text-[11px] font-semibold text-white shadow-lg transition-colors hover:bg-[#d83c3c]"
          >
            ↓ 읽지 않은 항목 더 보기
          </button>
        )}
      </div>   {/* end relative wrapper */}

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

    </>
  );
});


// Extracted to a real component so hooks (useChannelCategories, useState) are valid.
const ChannelSectionBody = memo(function ChannelSectionBody({
  classId,
  channels,
  selectedChannelId,
  effectiveUnread,
  effectiveHasUnread,
  effectiveThreadUnread,
  canCreateChannel,
  sensors,
  onChannelSelect,
  setSettingsChannel,
  onReorderChannels,
  onOpenCreateChannelModal,
}: {
  classId: string;
  channels: ChannelDto[];
  selectedChannelId: string | null;
  effectiveUnread: Map<string, number>;
  effectiveHasUnread: Map<string, boolean>;
  effectiveThreadUnread: Map<string, number> | undefined;
  canCreateChannel: boolean;
  sensors: ReturnType<typeof useSensors>;
  onChannelSelect: (ch: ChannelDto) => void;
  setSettingsChannel: (ch: ChannelDto) => void;
  onReorderChannels: ((reorderedChannels: ChannelDto[]) => void) | undefined;
  onOpenCreateChannelModal: () => void;
}) {
  const { data: categoriesData, refetch: refetchCategories } = useChannelCategories(classId);
  const rawCategories = categoriesData?.categories ?? [];
  const createCategory = useCreateChannelCategory(classId);
  const { toast } = useToast();

  // 카테고리 reorder optimistic UI: drop 후 서버 응답까지 표시 순서 유지
  const [optimisticCategoryOrder, setOptimisticCategoryOrder] = useState<string[] | null>(null);
  const categories = useMemo(() => {
    if (!optimisticCategoryOrder) return rawCategories;
    const byId = new Map(rawCategories.map((c) => [c.id, c]));
    const ordered = optimisticCategoryOrder.map((id) => byId.get(id)).filter((c): c is NonNullable<typeof c> => Boolean(c));
    // 서버에서 새 카테고리가 추가되면 optimistic order에 없을 수 있음 — 그건 뒤에 append
    for (const c of rawCategories) if (!optimisticCategoryOrder.includes(c.id)) ordered.push(c);
    return ordered;
  }, [rawCategories, optimisticCategoryOrder]);

  // 서버에서 받은 순서가 optimistic order와 같아지면 mirror 해제
  useEffect(() => {
    if (!optimisticCategoryOrder) return;
    const serverOrder = rawCategories.map((c) => c.id).join(',');
    if (serverOrder === optimisticCategoryOrder.join(',')) setOptimisticCategoryOrder(null);
  }, [rawCategories, optimisticCategoryOrder]);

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

  // 카테고리 추가 inline UI 상태
  const [creatingCategory, setCreatingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');

  // Drag overlay (active item ghost) — cross-category preview는 무한 루프 방지를 위해 제거.
  // 사용자는 DragOverlay ghost가 마우스를 따라다니며 빈 카테고리 droppable의 isOver 하이라이트로 위치를 확인한다.
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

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
        groups.get(null)!.push(ch);
      }
    }

    for (const list of groups.values()) {
      list.sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    }
    return groups;
  }, [textChannels, categories]);

  const activeChannel = activeDragId ? textChannels.find((c) => c.id === activeDragId) ?? null : null;

  // 드래그 중 over 항목의 소속 카테고리(또는 null=기본)를 식별.
  // - "empty:<sortableId>" → 빈 카테고리의 droppable
  // - "__default__" → 기본 섹션
  // - 카테고리 id 자체 → 그 카테고리 헤더 위로 drop된 경우. 채널을 그 카테고리 끝에 append하는 동작이 의도된 동작.
  // - 채널 id → 그 채널이 소속된 카테고리
  function findContainer(id: string | number): string | null | undefined {
    if (typeof id === 'string' && id.startsWith('empty:')) {
      const inner = id.slice('empty:'.length);
      return inner === '__default__' ? null : inner;
    }
    if (id === '__default__') return null;
    for (const cat of categories) {
      if (cat.id === id) return cat.id;
    }
    const ch = textChannels.find((c) => c.id === id);
    if (ch) return ch.categoryId ?? null;
    return undefined;
  }

  function handleDragStart(event: DragStartEvent) {
    setActiveDragId(String(event.active.id));
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveDragId(null);
    const { active, over } = event;
    if (!over || active.id === over.id || !canCreateChannel) return;

    // active가 카테고리 자체면 카테고리 reorder (채널과 별개 처리)
    const categoryIds = categories.map((c) => c.id);
    if (categoryIds.includes(String(active.id))) {
      if (!categoryIds.includes(String(over.id))) return;
      const oldIndex = categoryIds.indexOf(String(active.id));
      const newIndex = categoryIds.indexOf(String(over.id));
      if (oldIndex === -1 || newIndex === -1) return;
      const reordered = arrayMove(categories, oldIndex, newIndex);
      const newOrder = reordered.map((c) => c.id);
      // optimistic: 즉시 새 순서로 표시 (snap 방지)
      setOptimisticCategoryOrder(newOrder);

      Promise.all(
        reordered.map((cat, i) =>
          fetch(`/api/v1/channel-categories/${cat.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ position: (i + 1) * 1000 }),
          }),
        ),
      ).then((results) => {
        const allOk = results.every((r) => r.ok);
        if (!allOk) {
          toast('카테고리 순서 저장 실패', 'error');
          setOptimisticCategoryOrder(null);
        }
        // 성공/실패 모두 서버 상태 다시 동기 (실패 시 원상복구 효과도)
        void refetchCategories();
      }).catch(() => {
        toast('카테고리 순서 저장 실패', 'error');
        setOptimisticCategoryOrder(null);
        void refetchCategories();
      });
      return;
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

  async function handleCreateCategory() {
    const trimmed = newCategoryName.trim();
    if (!trimmed) return;
    try {
      await createCategory.mutateAsync(trimmed);
      setNewCategoryName('');
      setCreatingCategory(false);
    } catch {
      // 무시 — 사용자가 다시 시도
    }
  }

  return (
    <DndContext
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      sensors={sensors}
    >
      {creatingCategory && (
        <div className="mb-2 px-1">
          <input
            name="newCategoryInline"
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            onBlur={() => { if (!newCategoryName.trim()) setCreatingCategory(false); }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void handleCreateCategory();
              if (e.key === 'Escape') { setNewCategoryName(''); setCreatingCategory(false); }
            }}
            autoFocus
            maxLength={50}
            placeholder="카테고리 이름 (Enter로 추가)"
            className="w-full rounded bg-zinc-800 px-2 py-1 text-xs text-zinc-200 outline-none ring-1 ring-orange-500/50"
          />
        </div>
      )}

      {/* 카테고리 묶음 wrapper — DndContext가 끝에 렌더하는 접근성 안내 div가 마지막 카테고리의
          last:mb-0를 가로채 섹션 간격이 벌어지므로, 카테고리만 별도 div로 감싸 :last-child가 적용되게 함. */}
      <div>
      {/* 기본 섹션 (categoryId=null) — header 동일 컴포넌트, canEdit=false로 rename/delete 불가.
          [+ 채널] [+ 카테고리] 버튼은 기본 카테고리 헤더 우측 rightActions slot에 위치. */}
      <ChannelCategorySection
        classId={classId}
        category={null}
        channels={channelsByCategory.get(null) ?? []}
        collapsed={collapsedIds.has('__default__')}
        canEdit={false}
        onToggle={() => toggleCollapse('__default__')}
        collapsedUnread={(channelsByCategory.get(null) ?? []).reduce((sum, ch) => sum + (effectiveUnread.get(ch.id) ?? 0), 0)}
        rightActions={canCreateChannel ? (
          <div className="flex gap-0.5">
            <button
              type="button"
              onClick={onOpenCreateChannelModal}
              className="rounded p-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300"
              title="채널 만들기"
              aria-label="채널 만들기"
            >
              <Plus size={11} />
            </button>
            <button
              type="button"
              onClick={() => setCreatingCategory(true)}
              className="rounded p-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-300"
              title="새 카테고리 추가"
              aria-label="새 카테고리 추가"
            >
              <FolderPlus size={11} />
            </button>
          </div>
        ) : undefined}
        renderChannel={(ch) => (
          <SortableChannelItem
            key={ch.id}
            ch={ch as ChannelDto}
            isActive={selectedChannelId === ch.id}
            unread={effectiveUnread.get(ch.id) ?? 0}
            hasUnread={effectiveHasUnread.get(ch.id) ?? false}
            threadReplyUnread={effectiveThreadUnread?.get(ch.id) ?? 0}
            canManage={canCreateChannel}
            isDraggable={canCreateChannel}
            onSelect={() => onChannelSelect(ch as ChannelDto)}
            onSettings={() => setSettingsChannel(ch as ChannelDto)}
          />
        )}
      />

      <SortableContext
        items={categories.map((c) => c.id)}
        strategy={verticalListSortingStrategy}
        id="__categories__"
      >
        {categories.map((cat) => (
          <ChannelCategorySection
            key={cat.id}
            classId={classId}
            category={cat}
            channels={channelsByCategory.get(cat.id) ?? []}
            collapsed={collapsedIds.has(cat.id)}
            canEdit={canCreateChannel}
            onToggle={() => toggleCollapse(cat.id)}
            collapsedUnread={(channelsByCategory.get(cat.id) ?? []).reduce((sum, ch) => sum + (effectiveUnread.get(ch.id) ?? 0), 0)}
            renderChannel={(ch) => (
              <SortableChannelItem
                key={ch.id}
                ch={ch as ChannelDto}
                isActive={selectedChannelId === ch.id}
                unread={effectiveUnread.get(ch.id) ?? 0}
                hasUnread={effectiveHasUnread.get(ch.id) ?? false}
                threadReplyUnread={effectiveThreadUnread?.get(ch.id) ?? 0}
                canManage={canCreateChannel}
                isDraggable={canCreateChannel}
                onSelect={() => onChannelSelect(ch as ChannelDto)}
                onSettings={() => setSettingsChannel(ch as ChannelDto)}
              />
            )}
          />
        ))}
      </SortableContext>
      </div>

      <DragOverlay>
        {activeChannel ? (
          <div className="flex items-center gap-1.5 rounded bg-[#3a3c42] px-2 py-1.5 text-[13px] text-white shadow-lg ring-1 ring-orange-500/40">
            <Hash size={15} className="opacity-60" />
            <span className="truncate">{activeChannel.name}</span>
          </div>
        ) : activeDragId && categories.some((c) => c.id === activeDragId) ? (
          <div className="flex items-center gap-1 rounded bg-zinc-900 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-200 shadow-lg ring-1 ring-orange-500/40">
            <span className="truncate">{categories.find((c) => c.id === activeDragId)?.name}</span>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
});


const SortableChannelItem = memo(function SortableChannelItem({
  ch, isActive, unread, hasUnread, threadReplyUnread, canManage, isDraggable, onSelect, onSettings,
}: {
  ch: ChannelDto;
  isActive: boolean;
  /** 멘션 카운트 — 빨강 배지 숫자. */
  unread: number;
  /** 안읽은 메시지 존재 — 흰/볼드. */
  hasUnread: boolean;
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

  const [muted, setMuted] = useState(() => isChannelMuted(ch.id));
  useEffect(() => {
    const update = () => setMuted(isChannelMuted(ch.id));
    update();
    window.addEventListener('campfire:mute-changed', update);
    return () => window.removeEventListener('campfire:mute-changed', update);
  }, [ch.id]);

  const Icon = ch.isPrivate ? Lock : ch.type === 'ANNOUNCEMENT' ? Megaphone : Hash;
  // 볼드/흰색 = 안읽음 존재(hasUnread), 빨강 배지 = 멘션 수(unread). 활성 채널은 둘 다 숨김.
  const showBold = hasUnread && !isActive;
  const showBadge = unread > 0 && !isActive;

  return (
    <li ref={setNodeRef} style={style} className="group/ch relative" data-unread-jump={!isActive && (hasUnread || threadReplyUnread > 0) ? '' : undefined} {...attributes} {...(isDraggable ? listeners : {})}>
      {isActive && (
        <div className="absolute -left-1 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r bg-white transition-all duration-200" />
      )}
      {showBold && (
        <div className="absolute -left-1 top-1/2 h-2.5 w-1 -translate-y-1/2 rounded-r bg-white transition-all duration-200" />
      )}
      <div className="relative flex items-center">
        <button
          onClick={onSelect}
          className={`flex flex-1 items-center gap-1.5 rounded px-2 py-1.5 text-[13px] transition-all duration-150 ${
            isActive
              ? 'bg-[#3a3c42] text-white'
              : showBold
                ? 'font-semibold text-white hover:bg-[#35373c]'
                : 'text-zinc-500 hover:bg-[#35373c] hover:text-zinc-300'
          } ${isDraggable ? 'cursor-grab active:cursor-grabbing' : ''}`}
        >
          <Icon size={15} className="flex-shrink-0 opacity-60" />
          <span className={`flex-1 truncate text-left ${muted ? 'text-zinc-600' : ''}`}>{ch.name}</span>
          {muted && <BellOff size={12} className="flex-shrink-0 text-zinc-600" />}
          {threadReplyUnread > 0 && !isActive && (
            <span className={`h-1.5 w-1.5 rounded-full bg-orange-500 flex-shrink-0 ${canManage ? 'group-hover/ch:invisible' : ''}`} title={`스레드 답글 ${threadReplyUnread}개`} />
          )}
          {showBadge && (
            <span className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full ${muted ? 'bg-zinc-600' : 'bg-[#f04747]'} px-1.5 text-[10px] font-bold leading-none text-white ${canManage ? 'group-hover/ch:invisible' : ''}`}>
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </button>
        {canManage && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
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
