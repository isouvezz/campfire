'use client';

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Hash, Megaphone, X, PhoneOff, Lock, FolderPlus, Plus, BellOff, ChevronDown, ChevronRight } from 'lucide-react';
import { safeSessionStorage, safeLocalStorage } from '@/lib/storage';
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
import { CreateCategoryModal } from '@/components/ui/CreateCategoryModal';
import { ChannelKebabMenu } from '@/components/ui/ChannelKebabMenu';
import { NewDmModal } from '@/components/ui/NewDmModal';
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';
import type { ChannelDto } from '@campfire/shared';
import { isManagementRole, isLectureModerator } from '@campfire/shared';
import { getChannelLevel, setChannelLevel } from '@/lib/notification-settings';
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
  onToggleFavoriteChannel?: (channelId: string) => void;
  onHideChannel?: (channelId: string) => void;
  onUnhideChannel?: (channelId: string) => void;
  onReorderChannels?: (reorderedChannels: ChannelDto[]) => void;
  onVoiceLeave?: () => void;
  voiceActiveChannelId?: string | null;
  voiceIsConnecting?: boolean;
  voiceParticipants?: Map<string, { userId: string; userName: string; avatarUrl?: string | null }[]>;
  voiceParticipantStates?: Map<string, { isMuted: boolean; isSpeaking: boolean }>;
  getUserStatus?: (userId: string) => string;
  /** 채널 목록 초기 로드 실패 여부 */
  channelFetchError?: boolean;
  /** 채널 목록 재시도 콜백 */
  onRetryChannelFetch?: () => void;
  /** 채널 목록 첫 로드 중 — 스켈레톤 표시. */
  loading?: boolean;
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
  onToggleFavoriteChannel,
  onHideChannel,
  onUnhideChannel,
  onReorderChannels,
  onVoiceLeave,
  voiceActiveChannelId,
  voiceIsConnecting,
  voiceParticipants,
  voiceParticipantStates,
  getUserStatus,
  channelFetchError,
  onRetryChannelFetch,
  loading = false,
}: ChatSidebarProps) {
  const [dmList, setDmList] = useState<DmConversation[]>([]);
  // ALEX(AI 튜터) 고정 항목용 — 봇 정보 + (있으면) 기존 DM 채널 id. 대화 시작 전에도 항상 노출.
  const [alexInfo, setAlexInfo] = useState<{ id: string; name: string; avatarUrl?: string | null } | null>(null);
  const [alexChannelId, setAlexChannelId] = useState<string | null>(null);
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

  // ALEX 고정 항목의 선택/안읽음 상태 — 일반 DM 아이템과 동일하게 음영·배지를 주기 위함.
  const alexUnread = alexChannelId ? (effectiveUnread.get(alexChannelId) ?? 0) : 0;
  const alexSelected = alexChannelId != null && selectedChannelId === alexChannelId;
  const alexHasUnread = alexUnread > 0 && !alexSelected;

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

  // ALEX(AI 튜터) DM 시작 — 봇은 검색에 안 떠 전용 엔드포인트로 find-or-create 후 이동.
  const [startingAlex, setStartingAlex] = useState(false);
  const handleStartAlexDm = useCallback(async () => {
    if (startingAlex) return;
    setStartingAlex(true);
    try {
      const res = await fetch('/api/v1/dm/alex', { method: 'POST' });
      if (res.ok) {
        const json = (await res.json()) as { data: { channelId: string; otherUser: { name: string } } };
        setAlexChannelId(json.data.channelId);
        onDmSelect?.(json.data.channelId, json.data.otherUser.name ?? 'ALEX');
        window.dispatchEvent(new Event('dm-list-refresh'));
      } else {
        console.error('[ChatSidebar] ALEX DM 시작 실패', await res.text());
      }
    } catch (err) {
      console.error('[ChatSidebar] ALEX DM 네트워크 오류', err);
    } finally {
      setStartingAlex(false);
    }
  }, [startingAlex, onDmSelect]);

  // ALEX 고정 항목 클릭 — 채널이 이미 있으면 바로 이동, 없으면 find-or-create.
  const handleOpenAlex = useCallback(() => {
    if (alexChannelId) {
      onDmSelect?.(alexChannelId, alexInfo?.name ?? 'ALEX');
      return;
    }
    void handleStartAlexDm();
  }, [alexChannelId, alexInfo, onDmSelect, handleStartAlexDm]);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // 새 DM 시작 — 별도 모달(NewDmModal)
  const [showNewDmModal, setShowNewDmModal] = useState(false);
  // DM 섹션 접기/펼치기 — 기본 펼침, 선택은 localStorage 영속.
  // 기본값 false(펼침)로 시작하고 영속값은 마운트 후 적용한다. useState 초기화에서 localStorage를
  // 읽으면 SSR(펼침) ↔ 클라(접힘) 구조 불일치로 React #418 하이드레이션 에러가 난다(QA에서 확인).
  const [dmCollapsed, setDmCollapsedState] = useState<boolean>(false);
  useEffect(() => {
    if (safeLocalStorage.getItem('chat-sidebar-dm-collapsed') === '1') setDmCollapsedState(true);
  }, []);
  const toggleDmCollapsed = useCallback(() => {
    setDmCollapsedState((prev) => {
      const next = !prev;
      safeLocalStorage.setItem('chat-sidebar-dm-collapsed', next ? '1' : '0');
      return next;
    });
  }, []);
  // 접힘 시 헤더에 표시할 안읽음 합계 — DM 목록 + ALEX(둘 다 DM 섹션 소속).
  const dmUnreadTotal = useMemo(() => {
    let sum = alexUnread;
    for (const dm of dmList) sum += effectiveUnread.get(dm.channelId) ?? 0;
    return sum;
  }, [dmList, effectiveUnread, alexUnread]);

  const canCreateChannel = userRole === 'ADMIN' || isManagementRole(userRole);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 10 } }));

  const favoriteChannels = useMemo(
    () =>
      channels
        .filter((ch) => ch.type !== 'DM' && ch.type !== 'VOICE' && ch.isFavorited && !ch.isHidden)
        .sort((a, b) => (a.favoritePosition ?? 0) - (b.favoritePosition ?? 0)),
    [channels],
  );

  const hiddenChannels = useMemo(
    () => channels
      .filter((ch) => ch.type !== 'DM' && ch.type !== 'VOICE' && ch.isHidden)
      .sort((a, b) => a.name.localeCompare(b.name)),
    [channels],
  );
  // 숨김 채널 섹션은 새로고침(마운트) 시 항상 접힌 상태로 시작 — 숨김의 목적(시야에서 제거) 유지.
  // 세션 중 펼치더라도 새로고침하면 다시 접힘. (다른 카테고리와 달리 펼침 상태를 영속하지 않음)
  const [hiddenCollapsed, setHiddenCollapsed] = useState(true);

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

    // ALEX 봇 정보 + 기존 DM 채널 id 로드 (채널 생성 안 함). 고정 항목 렌더용.
    fetch('/api/v1/dm/alex')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (json?.data) {
          setAlexInfo(json.data.bot as { id: string; name: string; avatarUrl?: string | null });
          setAlexChannelId((json.data.channelId as string | null) ?? null);
        }
      })
      .catch(() => {});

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
        <div ref={scrollRef} className="h-full overflow-y-auto" data-tour="channel-sidebar">
        {/* 강의 entry (사이드바 최상단 — 일반 채널과 구분되는 디자인) */}
        {/* userRole은 글로벌 ADMIN이면 'ADMIN'으로 마스킹됨(AppShell). isLectureModerator('ADMIN')=false라
            ADMIN이 닫힌 강의를 못 열던 버그 → 채널 생성 권한(위)과 동일하게 ADMIN을 명시 허용. */}
        {selectedClassId && <LectureEntry classId={selectedClassId} canOpen={userRole === 'ADMIN' || isLectureModerator(userRole)} />}

        {/* 채널 목록 로딩 스켈레톤 — 첫 로드 중(채널 빈 상태)일 때만. */}
        {loading && (
          <div className="px-2 pt-2" aria-label="채널 불러오는 중">
            {[3, 4].map((rows, gi) => (
              <div key={gi} className="mb-3">
                <div className="mb-1.5 ml-1 h-2.5 w-16 animate-pulse rounded bg-hover" />
                {Array.from({ length: rows }).map((_, i) => (
                  <div key={i} className="flex items-center gap-2 px-2 py-1.5">
                    <div className="h-3.5 w-3.5 shrink-0 animate-pulse rounded bg-hover" />
                    <div className="h-3 animate-pulse rounded bg-hover" style={{ width: `${55 + ((i * 13 + gi * 7) % 35)}%` }} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}

        {/* 즐겨찾기 섹션 */}
        {selectedClassId && (
          <FavoritesSection
            favorites={favoriteChannels}
            renderChannel={(ch) => (
              <SortableChannelItem
                key={ch.id}
                ch={ch}
                isActive={selectedChannelId === ch.id}
                unread={effectiveUnread.get(ch.id) ?? 0}
                hasUnread={effectiveHasUnread.get(ch.id) ?? false}
                threadReplyUnread={effectiveThreadUnread?.get(ch.id) ?? 0}
                isHidden={ch.isHidden ?? false}
                isDraggable={true}
                onSelect={() => onChannelSelect(ch)}
                onToggleFavorite={() => onToggleFavoriteChannel?.(ch.id)}
                onHide={() => onHideChannel?.(ch.id)}
                onUnhide={() => onUnhideChannel?.(ch.id)}
              />
            )}
            onReorder={handleFavoritesReorder}
          />
        )}

        {/* 채널 목록 로드 실패 인-플레이스 재시도 */}
        {channelFetchError && (
          <div className="mx-2 my-2 flex items-center justify-between rounded-lg border border-red-300 bg-red-50 px-3 py-2 dark:border-red-700/50 dark:bg-red-900/20">
            <span className="text-xs text-red-700 dark:text-red-300">채널을 불러오지 못했습니다</span>
            <button
              type="button"
              onClick={onRetryChannelFetch}
              className="ml-2 shrink-0 rounded px-2 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-100 dark:text-red-300 dark:hover:bg-red-800/30"
            >
              재시도
            </button>
          </div>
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
            onToggleFavoriteChannel={onToggleFavoriteChannel}
            onHideChannel={onHideChannel}
            onUnhideChannel={onUnhideChannel}
            onReorderChannels={onReorderChannels}
            onOpenCreateChannelModal={() => setShowCreateModal(true)}
          />
        </div>

        {/* 보이스 채널 섹션 */}
        {channels.some((ch) => ch.type === 'VOICE') && (
          <div className="px-2 py-2">
            <div className="flex items-center gap-1 px-1 py-0.5 text-[12px] font-semibold uppercase tracking-wider text-muted-foreground">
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
                        <div className="absolute -left-1 top-1/2 h-2.5 w-1 -translate-y-1/2 rounded-r bg-campfire-500 dark:bg-white transition-all duration-200" />
                      )}
                      <button
                        onClick={() => onChannelSelect(ch)}
                        disabled={voiceIsConnecting}
                        className={`flex flex-1 items-center gap-1.5 rounded px-2 py-1.5 text-[13px] transition-colors disabled:opacity-50 ${
                          isActive
                            ? 'bg-green-600/15 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                            : isViewing
                              ? 'bg-campfire-500/10 text-foreground-strong dark:bg-surface-hover'
                              : vHasUnread
                                ? 'font-semibold text-foreground-strong hover:bg-surface-hover'
                                : 'text-subtle-foreground hover:bg-surface-hover hover:text-hover-foreground'
                        } ${isActive ? 'pr-7' : ''}`}
                      >
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="flex-shrink-0 opacity-60"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>
                        <span className="flex-1 truncate text-left">{ch.name}</span>
                        {showVoiceBadge && (
                          <span className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#f04747] px-1.5 text-[10px] font-bold leading-none text-white ${canCreateChannel ? 'group-hover/voice:invisible' : ''}`}>
                            {vMention > 99 ? '99+' : vMention}
                          </span>
                        )}
                        {pList.length > 0 && (
                          <span className="text-[10px] text-faint-foreground">{pList.length}</span>
                        )}
                      </button>
                      {isActive && (
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); onVoiceLeave?.(); }}
                          className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-subtle-foreground transition-colors hover:bg-red-600/20 hover:text-red-600 dark:hover:text-red-400"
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
                            <div key={p.userId} className="flex items-center gap-2 py-0.5 text-[11px] text-subtle-foreground">
                              <div className={`shrink-0 rounded-full ${isSpeaking ? 'ring-2 ring-green-400/60' : ''}`}>
                                <AvatarWithStatus userId={p.userId} name={p.userName} avatarUrl={p.avatarUrl} size="xs" showStatus={false} />
                              </div>
                              <span className={`flex-1 truncate ${isSpeaking ? 'text-hover-foreground' : ''}`}>{p.userName}</span>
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

        {/* 숨김 채널 섹션 — 숨긴 채널이 있을 때만 표시, 접기 가능 */}
        {selectedClassId && hiddenChannels.length > 0 && (
          <div className="px-2 py-2">
            <button
              type="button"
              onClick={() => setHiddenCollapsed((v) => !v)}
              className="flex w-full items-center gap-1 px-1 py-0.5 text-[12px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground-bright"
            >
              <span className="flex-1 text-left">숨김 채널</span>
              <span className="text-faint-foreground">{hiddenChannels.length}</span>
            </button>
            {!hiddenCollapsed && (
              <ul className="mt-1 space-y-1">
                {hiddenChannels.map((ch) => (
                  <SortableChannelItem
                    key={ch.id}
                    ch={ch}
                    isActive={selectedChannelId === ch.id}
                    unread={effectiveUnread.get(ch.id) ?? 0}
                    hasUnread={effectiveHasUnread.get(ch.id) ?? false}
                    threadReplyUnread={effectiveThreadUnread?.get(ch.id) ?? 0}
                    isDraggable={false}
                    isHidden
                    onSelect={() => onChannelSelect(ch)}
                    onToggleFavorite={() => onToggleFavoriteChannel?.(ch.id)}
                    onHide={() => onHideChannel?.(ch.id)}
                    onUnhide={() => onUnhideChannel?.(ch.id)}
                  />
                ))}
              </ul>
            )}
          </div>
        )}

        {/* DM 섹션 — 항상 헤더 표시 (빈 목록이어도 새 DM 시작 가능) */}
        {selectedClassId && (
          <div className="px-2 py-2">
            <div className="flex items-center gap-1 px-1 py-0.5">
              <button
                type="button"
                onClick={toggleDmCollapsed}
                className="flex min-w-0 flex-1 items-center gap-1 text-[12px] font-semibold uppercase tracking-wider text-muted-foreground hover:text-foreground-bright"
                aria-label={dmCollapsed ? 'DM 펼치기' : 'DM 접기'}
              >
                <span className="min-w-0 truncate text-left">다이렉트 메시지</span>
                {dmCollapsed ? <ChevronRight size={11} className="shrink-0" /> : <ChevronDown size={11} className="shrink-0" />}
                {/* 접힘 시: "+" 대신 안읽음 합계 빨강 배지(0이면 미표시). */}
                {dmCollapsed && dmUnreadTotal > 0 && (
                  <span className="ml-auto inline-flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-[#f04747] px-1 text-[9px] font-bold leading-none text-white">
                    {dmUnreadTotal > 99 ? '99+' : dmUnreadTotal}
                  </span>
                )}
              </button>
              {!dmCollapsed && (
                <button
                  type="button"
                  onClick={() => setShowNewDmModal(true)}
                  className="rounded p-1 text-subtle-foreground dark:text-hover-foreground transition-colors hover:bg-surface-hover dark:hover:bg-control hover:text-foreground-strong"
                  title="새 메시지"
                  aria-label="새 메시지"
                >
                  <Plus size={13} />
                </button>
              )}
            </div>

            {!dmCollapsed && dmList.length === 0 && !alexInfo && (
              <p className="mt-1 px-2 py-1 text-[11px] text-faint-foreground">첫 DM을 시작해 보세요</p>
            )}

            {!dmCollapsed && (alexInfo || dmList.length > 0) && (
              <ul className="mt-1 space-y-1.5">
                {/* ALEX(AI 튜터) — 일반 DM과 동일한 모양으로 항상 최상단 고정. 봇은 검색에 안 떠
                    전용 진입점(handleOpenAlex)으로 find-or-create. 숨기기(x) 없음. */}
                {alexInfo && (
                  <li key="alex-pinned" className="relative">
                    <button
                      onClick={handleOpenAlex}
                      disabled={startingAlex}
                      className={`flex w-full items-center gap-2 rounded px-2 py-1 text-[13px] text-left transition-all duration-150 disabled:opacity-50 ${
                        alexSelected
                          ? 'bg-surface-active text-foreground-strong'
                          : alexHasUnread
                            ? 'font-semibold text-foreground-strong hover:bg-surface-hover'
                            : 'text-subtle-foreground hover:bg-surface-hover hover:text-hover-foreground'
                      }`}
                      title="ALEX에게 질문"
                    >
                      {/* ALEX(봇)는 presence가 없으므로 항상 온라인(초록 점)으로 고정 표시. */}
                      <AvatarWithStatus userId={alexInfo.id} name={alexInfo.name} avatarUrl={alexInfo.avatarUrl} status="online" size="xs" />
                      <span className="flex-1 truncate">{alexInfo.name}</span>
                      {alexHasUnread && (
                        <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#f04747] px-1.5 text-[10px] font-bold leading-none text-white">
                          {alexUnread > 99 ? '99+' : alexUnread}
                        </span>
                      )}
                    </button>
                  </li>
                )}
                {sortedDmList.map((dm) => {
                  const dmUnread = effectiveUnread.get(dm.channelId) ?? 0;
                  const hasDmUnread = dmUnread > 0 && selectedChannelId !== dm.channelId;
                  return (
                  <li key={dm.channelId} className="group/dm relative" data-unread-jump={hasDmUnread ? '' : undefined}>
                    {hasDmUnread && (
                      <div className="absolute -left-1 top-1/2 h-2.5 w-1 -translate-y-1/2 rounded-r bg-campfire-500 dark:bg-white transition-all duration-200" />
                    )}
                    <button
                      onClick={() => onDmSelect?.(dm.channelId, dm.otherUser.name)}
                      className={`flex w-full items-center gap-2 rounded px-2 py-1 text-[13px] text-left transition-all duration-150 ${
                        selectedChannelId === dm.channelId
                          ? 'bg-campfire-500/10 text-foreground-strong font-medium dark:bg-surface-active dark:font-normal'
                          : hasDmUnread
                            ? 'font-semibold text-foreground-strong hover:bg-surface-hover'
                            : 'text-subtle-foreground hover:bg-surface-hover hover:text-hover-foreground'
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
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:bg-surface-hover dark:hover:bg-control hover:text-foreground group-hover/dm:opacity-100"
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

      {/* 새 메시지(DM) 모달 */}
      {selectedClassId && (
        <NewDmModal
          open={showNewDmModal}
          classId={selectedClassId}
          onClose={() => setShowNewDmModal(false)}
          onStarted={(channelId, name) => onDmSelect?.(channelId, name)}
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
  onToggleFavoriteChannel,
  onHideChannel,
  onUnhideChannel,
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
  onToggleFavoriteChannel: ((channelId: string) => void) | undefined;
  onHideChannel: ((channelId: string) => void) | undefined;
  onUnhideChannel: ((channelId: string) => void) | undefined;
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

  // 기본 빈 Set(전부 펼침, SSR-safe)으로 시작하고 영속(접힘) 상태는 마운트 후 적용한다.
  // useState 초기화에서 localStorage를 읽으면 SSR(펼침)↔클라(접힘) 구조 불일치로 React #418 하이드레이션
  // 에러가 난다(DM 접기와 동일 패턴). classId 변경 시에도 그 클래스의 접힘 상태를 다시 적용.
  const [collapsedIds, setCollapsedIdsState] = useState<Set<string>>(new Set());
  useEffect(() => {
    setCollapsedIdsState(getCollapsedCategories(classId));
  }, [classId]);
  const toggleCollapse = (categoryId: string) => {
    setCollapsedIdsState((prev) => {
      const next = new Set(prev);
      if (next.has(categoryId)) next.delete(categoryId);
      else next.add(categoryId);
      setCollapsedCategories(classId, next);
      return next;
    });
  };

  // 카테고리 생성 모달 open 상태
  const [creatingCategory, setCreatingCategory] = useState(false);

  // Drag overlay (active item ghost) — cross-category preview는 무한 루프 방지를 위해 제거.
  // 사용자는 DragOverlay ghost가 마우스를 따라다니며 빈 카테고리 droppable의 isOver 하이라이트로 위치를 확인한다.
  const [activeDragId, setActiveDragId] = useState<string | null>(null);

  const allTextChannels = channels.filter((ch) => ch.type !== 'DM' && ch.type !== 'VOICE');
  const textChannels = allTextChannels.filter((ch) => !ch.isFavorited && !ch.isHidden);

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

  async function handleCreateCategory(name: string) {
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      await createCategory.mutateAsync(trimmed);
      setCreatingCategory(false);
    } catch (e) {
      toast(e instanceof Error ? e.message : '카테고리 생성에 실패했습니다', 'error');
    }
  }

  return (
    <DndContext
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      sensors={sensors}
    >
      <CreateCategoryModal
        isOpen={creatingCategory}
        onClose={() => setCreatingCategory(false)}
        onCreate={(name) => { void handleCreateCategory(name); }}
        isPending={createCategory.isPending}
      />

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
              className="rounded p-1 text-subtle-foreground transition-colors hover:bg-hover hover:text-hover-foreground"
              title="채널 만들기"
              aria-label="채널 만들기"
            >
              <Plus size={11} />
            </button>
            <button
              type="button"
              onClick={() => setCreatingCategory(true)}
              className="rounded p-1 text-subtle-foreground transition-colors hover:bg-hover hover:text-hover-foreground"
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
            isHidden={(ch as ChannelDto).isHidden ?? false}
            isDraggable={canCreateChannel}
            onSelect={() => onChannelSelect(ch as ChannelDto)}
            onToggleFavorite={() => onToggleFavoriteChannel?.(ch.id)}
            onHide={() => onHideChannel?.(ch.id)}
            onUnhide={() => onUnhideChannel?.(ch.id)}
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
                isHidden={(ch as ChannelDto).isHidden ?? false}
                isDraggable={canCreateChannel}
                onSelect={() => onChannelSelect(ch as ChannelDto)}
                onToggleFavorite={() => onToggleFavoriteChannel?.(ch.id)}
                onHide={() => onHideChannel?.(ch.id)}
                onUnhide={() => onUnhideChannel?.(ch.id)}
              />
            )}
          />
        ))}
      </SortableContext>
      </div>

      <DragOverlay>
        {activeChannel ? (
          <div className="flex items-center gap-1.5 rounded bg-surface-active px-2 py-1.5 text-[13px] text-foreground-strong shadow-lg ring-1 ring-orange-500/40">
            <Hash size={15} className="opacity-60" />
            <span className="truncate">{activeChannel.name}</span>
          </div>
        ) : activeDragId && categories.some((c) => c.id === activeDragId) ? (
          <div className="flex items-center gap-1 rounded bg-modal px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-foreground-bright shadow-lg ring-1 ring-orange-500/40">
            <span className="truncate">{categories.find((c) => c.id === activeDragId)?.name}</span>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
});


const SortableChannelItem = memo(function SortableChannelItem({
  ch, isActive, unread, hasUnread, threadReplyUnread, isHidden, isDraggable, onSelect, onToggleFavorite, onHide, onUnhide,
}: {
  ch: ChannelDto;
  isActive: boolean;
  /** 멘션 카운트 — 빨강 배지 숫자. */
  unread: number;
  /** 안읽은 메시지 존재 — 흰/볼드. */
  hasUnread: boolean;
  threadReplyUnread: number;
  isHidden: boolean;
  isDraggable: boolean;
  onSelect: () => void;
  onToggleFavorite: () => void;
  onHide: () => void;
  onUnhide: () => void;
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

  const [level, setLevel] = useState(() => getChannelLevel(ch.id));
  useEffect(() => {
    const update = () => setLevel(getChannelLevel(ch.id));
    update();
    window.addEventListener('campfire:mute-changed', update);
    return () => window.removeEventListener('campfire:mute-changed', update);
  }, [ch.id]);
  const muted = level === 'NONE';

  const Icon = ch.isPrivate ? Lock : ch.type === 'ANNOUNCEMENT' ? Megaphone : Hash;
  // 볼드/흰색 = 안읽음 존재(hasUnread), 빨강 배지 = 멘션 수(unread). 활성 채널은 둘 다 숨김.
  const showBold = hasUnread && !isActive;
  const showBadge = unread > 0 && !isActive;

  return (
    <li ref={setNodeRef} style={style} className="group/ch relative" data-unread-jump={!isActive && (hasUnread || threadReplyUnread > 0) ? '' : undefined} {...attributes} {...(isDraggable ? listeners : {})}>
      {isActive && (
        <div className="absolute -left-1 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r bg-campfire-500 dark:bg-white transition-all duration-200" />
      )}
      {showBold && (
        <div className="absolute -left-1 top-1/2 h-2.5 w-1 -translate-y-1/2 rounded-r bg-foreground-strong transition-all duration-200" />
      )}
      <div className="relative flex items-center">
        <button
          onClick={onSelect}
          className={`flex flex-1 items-center gap-1.5 rounded px-2 py-1.5 text-[13px] transition-all duration-150 ${
            isActive
              ? 'bg-campfire-500/10 text-foreground-strong font-medium dark:bg-surface-active dark:font-normal'
              : showBold
                ? 'font-semibold text-foreground-strong hover:bg-surface-hover'
                : 'text-subtle-foreground hover:bg-surface-hover hover:text-hover-foreground'
          } ${isDraggable ? 'cursor-grab active:cursor-grabbing' : ''}`}
        >
          <Icon size={15} className={`flex-shrink-0 ${isActive ? 'text-campfire-500 opacity-100 dark:text-current dark:opacity-60' : 'opacity-60'}`} />
          <span className={`flex-1 truncate text-left ${muted ? 'text-faint-foreground' : ''}`}>{ch.name}</span>
          {muted && <BellOff size={12} className="flex-shrink-0 text-faint-foreground" />}
          {threadReplyUnread > 0 && !isActive && (
            <span className="h-1.5 w-1.5 rounded-full bg-orange-500 flex-shrink-0 group-hover/ch:invisible" title={`스레드 답글 ${threadReplyUnread}개`} />
          )}
          {showBadge && (
            <span className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full ${muted ? 'bg-control-strong' : 'bg-[#f04747]'} px-1.5 text-[10px] font-bold leading-none text-white group-hover/ch:invisible`}>
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </button>
        <ChannelKebabMenu
          isFavorited={ch.isFavorited ?? false}
          isHidden={isHidden}
          notifLevel={level}
          onToggleFavorite={onToggleFavorite}
          onHide={onHide}
          onUnhide={onUnhide}
          onSetNotifLevel={(lvl) => setChannelLevel(ch.id, lvl)}
        />
      </div>
    </li>
  );
});
