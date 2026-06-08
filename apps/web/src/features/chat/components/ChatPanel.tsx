'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { MessageList } from './MessageList';
import { ChatInput, type ChatInputHandle } from './ChatInput';
import { isFileDrag } from './_lib';
import { useFileDropZone } from '../hooks/useFileDropZone';
import { ThreadPanel } from './ThreadPanel';
import { PinPanel } from './PinPanel';
import { useMessages } from '../hooks/useMessages';
import { isNativeMobile, pushBackHandler } from '@/lib/mobile-bridge';
import { isOptimisticMessageId } from '../hooks/_lib';
import { useTypingIndicator } from '../hooks/useTypingIndicator';
import { useMentionInboxUnread } from '../hooks/useMentionInboxUnread';
import { isNotificationInScope } from '../lib/notification-scope';
import { readLastActiveClassIdFromCookie } from '@/lib/last-active-class';
import { useToast } from '@/components/ui/Toast';
import { ChannelMembersModal } from '@/components/ui/ChannelMembersModal';
import { MemberPanel } from './MemberPanel';
import { UserProfilePopup } from '@/components/ui/UserProfilePopup';
import { GroupMentionPopup } from '@/components/ui/GroupMentionPopup';
import { Tooltip } from '@/components/ui/Tooltip';
import { AtSign, Megaphone, Menu, MessagesSquare, Search, Star } from 'lucide-react';
import type { Socket } from 'socket.io-client';
import { ChannelNotifBellMenu } from '@/components/ui/ChannelNotifBellMenu';
import type { MessageDto } from '@campfire/shared';
import { isLectureModerator, isManagementRole, mentionLinksToPlainText } from '@campfire/shared';
import { NotificationInbox } from './NotificationInbox';
import { ThreadListPanel } from './ThreadListPanel';
import { ChannelLockedPlate } from './ChannelLockedPlate';
import { ChatHeaderActionsMenu } from './ChatHeaderActionsMenu';
import type { ThreadReplyNotification } from '../hooks/useThreadReplyNotifications';
import { CustomEmojiProvider } from './CustomEmojiContext';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

interface ChatPanelProps {
  channelId: string | null;
  channelName: string | null;
  channelDescription?: string | null;
  channelType?: string;
  classId: string | null;
  classRole?: string;
  isPrivateChannel?: boolean;
  canAccessContent?: boolean;
  socket: Socket | null;
  getUserStatus?: (userId: string) => string;
  onMarkAsRead?: (channelId: string, messageId: string) => void;
  onNavigateDm?: (targetUserId: string) => void;
  onSearchOpen?: () => void;
  onMentionNavigate?: (target: { channelId: string; messageId: string; parentMessageId?: string; classId: string | null; isDirectMessage: boolean }) => void;
  targetMessageId?: string | null;
  openThreadRequest?: { parentId: string; replyId: string } | null;
  onThreadRequestConsumed?: () => void;
  threadNotifications?: ThreadReplyNotification[];
  onMarkThreadRead?: (notificationId: string) => Promise<void>;
  onMarkAllThreadRead?: (classId: string | null) => Promise<void>;
  isFavorited?: boolean;
  onToggleFavorite?: () => void;
  onOpenChannelDetail?: () => void;
  /** DM 상대 userId·아바타 — DM 헤더 @이름 클릭 시 프로필 팝업 표시용. */
  dmOtherUserId?: string;
  dmOtherUserAvatarUrl?: string | null;
  /** 모바일 햄버거 버튼 클릭 시 사이드바 열기 콜백 (AppShell에서 주입). */
  onOpenSidebar?: () => void;
  /**
   * 음성 컨트롤바 portal 슬롯(#vc-controls-slot) 렌더 여부. 접속 중인 음성채널의 채팅 패널에서만 true.
   * 무관한 채널에서도 렌더하면 VoiceControlBar 폴백이 그 슬롯에 portal돼 VoicePiP와 중복(퇴장 버튼 2개)된다.
   */
  showVoiceControlSlot?: boolean;
  /** true면 모든 폭에서 헤더 액션을 케밥 하나로 통합(화상채널 360px 채팅용). */
  compactActions?: boolean;
  /** 채널 헤더 바로 아래에 렌더되는 배너(모바일 화상 바 등). 노드 자체가 반응형 가드를 가짐. */
  headerBanner?: React.ReactNode;
  /**
   * 강의 옆 임베드 모드 — 헤더 chrome(채널명·검색·멘션함·핀·스레드·멤버·알림벨·즐겨찾기·햄버거)을 숨기고,
   * 우측 보조 패널(멤버/핀/스레드/멘션함)을 열지 않는다. 메시지 목록+입력창+타이핑·답장 미리보기는 그대로.
   * false(기본)면 동작 완전 동일.
   */
  embedded?: boolean;
}

export function ChatPanel({
  channelId,
  channelName,
  channelDescription,
  channelType,
  classId,
  classRole,
  isPrivateChannel,
  canAccessContent = true,
  socket,
  getUserStatus,
  onMarkAsRead,
  onNavigateDm,
  onSearchOpen,
  onMentionNavigate,
  targetMessageId,
  openThreadRequest,
  onThreadRequestConsumed,
  threadNotifications = [],
  onMarkThreadRead,
  onMarkAllThreadRead,
  isFavorited = false,
  onToggleFavorite,
  onOpenChannelDetail,
  dmOtherUserId,
  dmOtherUserAvatarUrl,
  onOpenSidebar,
  showVoiceControlSlot = false,
  compactActions = false,
  headerBanner,
  embedded = false,
}: ChatPanelProps) {
  const router = useRouter();
  const { data: session } = useSession();
  // 메시지에 표시할 역할은 클래스 단위(classRole) — 강사 태그/노란 이름은 enrollment.role 기준
  // session.user.name 채움은 PR #55(jwt/session callback)와 PR #59(jwt 백워드 호환)에서 보장됨.
  // 별도 isSessionReady 가드는 useSession 상태 transition으로 disabled가 영구 stuck되는 부작용이 있어 두지 않음.
  const currentUser = session?.user
    ? { id: session.user.id, name: session.user.name ?? '', role: classRole }
    : undefined;
  const [localScrollTarget, setLocalScrollTarget] = useState<string | null>(null);
  const [scrollNonce, setScrollNonce] = useState(0);
  const {
    messages,
    isLoading,
    fetchError,
    hasMore,
    loadMore,
    retryLoad,
    sendMessage,
    editMessage,
    deleteMessage,
    retryMessage,
    dismissFailedMessage,
  } = useMessages(channelId, socket, currentUser, localScrollTarget ?? targetMessageId, classId);
  const { typingText, emitTyping, emitTypingStop } = useTypingIndicator(channelId, socket);
  const [threadMessage, setThreadMessage] = useState<MessageDto | null>(null);
  const [threadByIdTarget, setThreadByIdTarget] = useState<{ parentId: string } | null>(null);
  const [threadHighlightReplyId, setThreadHighlightReplyId] = useState<string | null>(null);
  // 모아보기(목록)에서 연 스레드인지 — 닫을 때 목록으로 복귀할지 결정
  const [threadReturnToList, setThreadReturnToList] = useState(false);
  const [isPinPanelOpen, setIsPinPanelOpen] = useState(false);
  const [isMemberPanelOpen, setIsMemberPanelOpen] = useState(false);
  const [isMentionInboxOpen, setIsMentionInboxOpen] = useState(false);
  // '내 알림'·헤더 점을 현재 열린 클래스로 스코프. 클래스 컨텍스트가 없으면(전역 DM 등)
  // 마지막으로 본 클래스(lastActiveClassId 쿠키)로 폴백한다.
  const [lastActiveClassId, setLastActiveClassId] = useState<string | null>(null);
  useEffect(() => {
    if (typeof document !== 'undefined') setLastActiveClassId(readLastActiveClassIdFromCookie(document.cookie));
  }, [classId]);
  const effectiveClassId = classId ?? lastActiveClassId;
  // 스레드 답글 알림을 현재 클래스로 한 번 필터해 뱃지(점)·알림함에 동일하게 공급(DM은 항상 포함).
  const scopedThreadNotifications = useMemo(
    () => threadNotifications.filter((n) => isNotificationInScope(n, effectiveClassId)),
    [threadNotifications, effectiveClassId],
  );

  // 헤더 @ 아이콘 빨간 점 — 알림함과 동일 소스(미열람 멘션 + 미읽은 스레드 답글).
  // 멘션 도착 시 소켓으로 즉시 갱신, 알림함 "모두 읽음"·항목 읽음 시 함께 사라짐.
  const hasUnreadNotifications = useMentionInboxUnread(scopedThreadNotifications, socket, currentUser?.id ?? null, effectiveClassId);
  const [isThreadListOpen, setIsThreadListOpen] = useState(false);

  const unreadThreadParentIds = useMemo(
    () => new Set(threadNotifications.filter((n) => !n.isRead).map((n) => n.parentMessageId)),
    [threadNotifications],
  );

  const [isMemberModalOpen, setIsMemberModalOpen] = useState(false);
  const [confirmState, setConfirmState] = useState<{ message: string; onConfirm: () => void; confirmLabel?: string } | null>(null);

  // 네이티브 안드로이드 백버튼 — 열린 우측 패널/모달을 앱 종료 대신 닫는다(가장 최근에 연 것부터).
  useEffect(() => {
    if (!isNativeMobile() || !threadMessage) return;
    return pushBackHandler(() => { setThreadMessage(null); return true; });
  }, [threadMessage]);
  useEffect(() => {
    if (!isNativeMobile() || !isPinPanelOpen) return;
    return pushBackHandler(() => { setIsPinPanelOpen(false); return true; });
  }, [isPinPanelOpen]);
  useEffect(() => {
    if (!isNativeMobile() || !isMemberPanelOpen) return;
    return pushBackHandler(() => { setIsMemberPanelOpen(false); return true; });
  }, [isMemberPanelOpen]);
  useEffect(() => {
    if (!isNativeMobile() || !isMentionInboxOpen) return;
    return pushBackHandler(() => { setIsMentionInboxOpen(false); return true; });
  }, [isMentionInboxOpen]);
  useEffect(() => {
    if (!isNativeMobile() || !isThreadListOpen) return;
    return pushBackHandler(() => { setIsThreadListOpen(false); return true; });
  }, [isThreadListOpen]);
  useEffect(() => {
    if (!isNativeMobile() || !isMemberModalOpen) return;
    return pushBackHandler(() => { setIsMemberModalOpen(false); return true; });
  }, [isMemberModalOpen]);


  const [profilePopup, setProfilePopup] = useState<{
    userId: string;
    userName: string;
    userAvatarUrl?: string | null;
    userRole: string;
    position: { x: number; y: number };
  } | null>(null);
  const [groupPopup, setGroupPopup] = useState<{
    // 그룹 식별 토큰 — 신규 id 임베드 칩은 group.id, 레거시 @@slug 칩은 group.slug.
    token: string;
    position: { x: number; y: number };
  } | null>(null);
  const [replyTo, setReplyTo] = useState<MessageDto | null>(null);
  const { toast } = useToast();
  const chatInputRef = useRef<ChatInputHandle | null>(null);
  // 외부 스레드 열기 요청 중복 방지용 — 마지막으로 소비한 요청 키 기록
  const lastConsumedThreadKey = useRef<string | null>(null);

  const userId = session?.user?.id ?? '';
  const userName = session?.user?.name ?? '';
  const userRole = session?.user?.role ?? '';

  // markAsRead 디바운스 — 빠른 메시지 수신 시 API 폭격 방지
  const markAsReadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (channelId && messages.length > 0 && onMarkAsRead) {
      const latest = messages[0];
      if (latest && !isOptimisticMessageId(latest.id)) {
        if (markAsReadTimerRef.current) clearTimeout(markAsReadTimerRef.current);
        markAsReadTimerRef.current = setTimeout(() => {
          onMarkAsRead(channelId, latest.id);
        }, 500);
      }
    }
    return () => {
      if (markAsReadTimerRef.current) clearTimeout(markAsReadTimerRef.current);
    };
  }, [channelId, messages[0]?.id, onMarkAsRead]);

  // 채널 전환 시 thread + reply 모두 리셋. 이전엔 replyTo가 남아 다른 채널의 메시지로
  // 답장하는 사용자 실수 가능했음.
  useEffect(() => {
    setThreadMessage(null);
    setThreadByIdTarget(null);
    setThreadHighlightReplyId(null);
    setThreadReturnToList(false);
    setReplyTo(null);
    setLocalScrollTarget(null);
    lastConsumedThreadKey.current = null;
  }, [channelId]);

  // 멘션/검색 등 외부 네비게이션으로 prop targetMessageId가 갱신되면 로컬 스크롤 타깃을 비워
  // prop이 우선되도록 한다(stale 로컬 타깃이 외부 점프를 가리지 않게).
  useEffect(() => {
    setLocalScrollTarget(null);
  }, [targetMessageId]);

  // 스레드를 열면 해당 부모의 안 읽은 답글 알림을 읽음 처리 — 목록 오렌지 점·받은편지함 뱃지 제거.
  // 한 스레드에 답글 N개면 알림도 N개일 수 있어 매칭되는 항목을 모두 처리.
  const markThreadReadByParent = useCallback((parentId: string) => {
    for (const n of threadNotifications) {
      if (n.parentMessageId === parentId && !n.isRead) void onMarkThreadRead?.(n.notificationId);
    }
  }, [threadNotifications, onMarkThreadRead]);

  const handleOpenThread = useCallback((msg: MessageDto) => {
    markThreadReadByParent(msg.id);
    setThreadMessage(msg);
    setIsPinPanelOpen(false);
    setIsMemberPanelOpen(false);
    setIsMentionInboxOpen(false);
    setIsThreadListOpen(false);
  }, [markThreadReadByParent]);

  // 답장 인용 클릭 → 원본 메시지로 점프 (기존 스레드/핀 점프와 동일 파이프라인 재사용).
  const handleJumpToMessage = useCallback((messageId: string) => {
    setLocalScrollTarget(messageId);
    setScrollNonce((n) => n + 1);
  }, []);

  // 메시지 목록에서 스레드 열기 — 안정적 참조로 MessageList에 전달(인라인 화살표면 memo 무력화).
  const handleOpenThreadFromMessage = useCallback((msg: MessageDto) => {
    setThreadReturnToList(false);
    handleOpenThread(msg);
  }, [handleOpenThread]);

  const openThreadById = useCallback((targetParentId: string, highlight?: string, fromList = false) => {
    const loaded = messages.find((m) => m.id === targetParentId);
    setIsThreadListOpen(false);
    setThreadReturnToList(fromList);
    if (loaded) {
      setThreadByIdTarget(null);
      setThreadHighlightReplyId(highlight ?? null);
      handleOpenThread(loaded);
    } else {
      markThreadReadByParent(targetParentId);
      setThreadMessage(null);
      setThreadHighlightReplyId(highlight ?? null);
      setThreadByIdTarget({ parentId: targetParentId });
    }
  }, [messages, handleOpenThread, markThreadReadByParent]);

  // 외부에서 스레드 열기 요청 처리 (멘션·알림 클릭 시 AppShell이 주입)
  useEffect(() => {
    if (!openThreadRequest) return;
    const key = `${openThreadRequest.parentId}:${openThreadRequest.replyId}`;
    if (lastConsumedThreadKey.current === key) { onThreadRequestConsumed?.(); return; }
    lastConsumedThreadKey.current = key;
    openThreadById(openThreadRequest.parentId, openThreadRequest.replyId);
    onThreadRequestConsumed?.();
  }, [openThreadRequest, openThreadById, onThreadRequestConsumed]);

  const handleSendDm = useCallback(
    async (targetUserId: string) => {
      if (onNavigateDm) {
        onNavigateDm(targetUserId);
      } else {
        // 폴백: API 호출만
        const res = await fetch('/api/v1/dm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ targetUserId }),
        });
        if (res.ok) {
          toast('DM 채널이 생성되었습니다', 'success');
        }
      }
    },
    [onNavigateDm, toast],
  );

  const handleMention = useCallback((userName: string) => {
    chatInputRef.current?.insertText(`@${userName} `);
  }, []);

  // 채팅 메시지의 @사용자 클릭 — 같은 클래스에서 이름으로 사용자 검색해서 프로필 팝업.
  // class 컨텍스트가 있어야만 동작 (DM이나 클래스 미지정 채널에서는 검색 불가).
  const handleUserMentionClick = useCallback(
    async (name: string, e: React.MouseEvent) => {
      if (!classId) return;
      // 같은 이름의 동명이인이 있을 수 있으니 첫 매치를 사용. 동명이인 disambiguation은 Phase 2.
      const res = await fetch(
        `/api/v1/users/search?q=${encodeURIComponent(name)}&classId=${classId}`,
      );
      if (!res.ok) return;
      const json = (await res.json()) as {
        data: Array<{ id: string; name: string; role: string; avatarUrl?: string | null }>;
      };
      const exact = json.data.find((u) => u.name === name) ?? json.data[0];
      if (exact) {
        setProfilePopup({
          userId: exact.id,
          userName: exact.name,
          userAvatarUrl: exact.avatarUrl ?? null,
          userRole: exact.role,
          position: { x: e.clientX, y: e.clientY },
        });
        setGroupPopup(null);
      }
    },
    [classId],
  );

  // 채팅 메시지의 @@그룹 클릭 — 그룹 팝업 (멤버 목록 + 그룹 관리 페이지 링크).
  // token은 신규 id 임베드 칩이면 group.id, 레거시 @@slug 칩이면 group.slug.
  const handleGroupMentionClick = useCallback(
    (token: string, e: React.MouseEvent) => {
      if (!classId) return;
      setGroupPopup({ token, position: { x: e.clientX, y: e.clientY } });
      setProfilePopup(null);
    },
    [classId],
  );

  // 채팅 메시지의 #채널 클릭 — 해당 채널로 이동.
  const handleChannelMentionClick = useCallback((channelId: string) => {
    if (classId) router.push(`/c/${classId}/chat/${channelId}`);
  }, [classId, router]);

  // 비밀 채널 + canAccessContent=false 시 잠금 plate 표시
  const isContentBlocked = isPrivateChannel === true && canAccessContent === false;
  const canManage = session?.user?.role === 'ADMIN' || isManagementRole(classRole);
  // 핀 권한: 일반 채널은 강사·운영진(canManage), DM은 참가자 양쪽 허용
  const canManagePins = channelType === 'DM' ? true : canManage;

  // 헤더 액션 토글 — 데스크톱 아이콘 행과 모바일 케밥 메뉴가 공유(동작 동일). 한 패널 열면 나머지 닫음.
  const toggleMentionInbox = useCallback(() => {
    setIsMentionInboxOpen((v) => {
      if (!v) { setThreadMessage(null); setThreadByIdTarget(null); setThreadHighlightReplyId(null); setIsPinPanelOpen(false); setIsMemberPanelOpen(false); setIsThreadListOpen(false); }
      return !v;
    });
  }, []);
  const togglePinPanel = useCallback(() => {
    setIsPinPanelOpen((v) => {
      if (!v) { setThreadMessage(null); setThreadByIdTarget(null); setThreadHighlightReplyId(null); setIsMemberPanelOpen(false); setIsMentionInboxOpen(false); setIsThreadListOpen(false); }
      return !v;
    });
  }, []);
  const toggleThreadListPanel = useCallback(() => {
    setIsThreadListOpen((v) => !v);
    setIsPinPanelOpen(false); setIsMemberPanelOpen(false); setIsMentionInboxOpen(false);
    setThreadMessage(null); setThreadByIdTarget(null); setThreadHighlightReplyId(null);
  }, []);
  const toggleMemberPanel = useCallback(() => {
    setIsMemberPanelOpen((v) => {
      if (!v) { setThreadMessage(null); setThreadByIdTarget(null); setThreadHighlightReplyId(null); setIsPinPanelOpen(false); setIsMentionInboxOpen(false); setIsThreadListOpen(false); }
      return !v;
    });
  }, []);

  // 입력(=ChatInput) 노출 조건. 공지 채널은 강사·보조강사·매니저·ADMIN만 작성 가능 → 그 외엔 입력 없음.
  // (isManagementRole=매니저 전용이라 강사·보조강사가 막히던 버그 → isLectureModerator로 판정.)
  // 파일 드롭존도 이 조건 + 채널 선택됨일 때만 활성화한다.
  const canCompose =
    !!channelId &&
    !(channelType === 'ANNOUNCEMENT' && !isLectureModerator(classRole) && session?.user?.role !== 'ADMIN');

  // 채팅 영역 전체 파일 드롭존 — 입력창 단독이 아니라 메시지 영역까지 덮어 안정적으로 업로드.
  // (드롭존 로직·깜빡임 방지는 useFileDropZone로 추출 — 스레드 패널과 공유)
  const mainDrop = useFileDropZone({
    enabled: canCompose,
    onFiles: (files) => chatInputRef.current?.addFiles(files),
  });

  // 채팅 밖(사이드바·스레드 패널 등)에 파일을 떨궈도 브라우저가 파일을 열어버리지 않도록 전역 차단.
  // 파일 드래그일 때만 preventDefault → dnd-kit 등 비파일 DnD엔 영향 없음.
  useEffect(() => {
    const prevent = (e: globalThis.DragEvent) => {
      if (isFileDrag(e.dataTransfer?.types)) e.preventDefault();
    };
    window.addEventListener('dragover', prevent);
    window.addEventListener('drop', prevent);
    return () => {
      window.removeEventListener('dragover', prevent);
      window.removeEventListener('drop', prevent);
    };
  }, []);

  // 음성 컨트롤바(vc-controls-slot에 portal됨)는 입력창 위에 떠 있어, 그 높이만큼 메시지 목록 끝에
  // 여백을 줘야 최신 메시지가 바에 가리지 않는다. 슬롯 점유·크기를 관찰해 inset 계산.
  const vcSlotRef = useRef<HTMLDivElement>(null);
  const [voiceBarInset, setVoiceBarInset] = useState(0);
  useEffect(() => {
    const slot = vcSlotRef.current;
    if (!slot) {
      setVoiceBarInset(0); // 슬롯 없음(미입장/프리조인) → inset 0
      return;
    }
    const measure = () => setVoiceBarInset(slot.childElementCount > 0 ? slot.offsetHeight : 0);
    const mo = new MutationObserver(measure);
    mo.observe(slot, { childList: true });
    const ro = new ResizeObserver(measure);
    ro.observe(slot);
    measure();
    return () => { mo.disconnect(); ro.disconnect(); };
    // showVoiceControlSlot가 false→true로 바뀌면 슬롯 div가 비로소 마운트되므로(프리조인→입장),
    // 이 effect를 재실행해 vcSlotRef를 다시 읽고 observer를 부착해야 inset이 측정된다.
    // true→false면 슬롯 div가 언마운트돼 재실행 시 slot=null → observer 끊김 + inset 0 복귀.
  }, [showVoiceControlSlot]);

  if (isContentBlocked) {
    return (
      <div className="flex h-full">
        <div className="flex flex-1 flex-col min-w-0">
          {/* 채널 헤더 — plate 모드에서도 헤더 유지 */}
          <div className="hidden md:flex items-center justify-between border-b border-border-strong px-4 py-2 dark:shadow-[0_1px_3px_rgba(0,0,0,0.2)]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex items-center gap-1.5 text-base font-bold text-foreground-strong shrink-0">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="text-subtle-foreground"
                >
                  <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
                <span>{channelName ? `# ${channelName}` : '#'}</span>
              </div>
            </div>
          </div>
          <ChannelLockedPlate
            canManage={canManage}
            onOpenSettings={() => setIsMemberModalOpen(true)}
            onDelete={() => {
              setConfirmState({
                message: '정말 삭제하시겠습니까?',
                confirmLabel: '삭제',
                onConfirm: async () => {
                  setConfirmState(null);
                  const res = await fetch(`/api/v1/channels/${channelId}`, { method: 'DELETE' });
                  if (res.ok) {
                    window.dispatchEvent(new Event('campfire:channels:refetch'));
                    router.push('/c');
                  } else {
                    toast('채널 삭제 실패', 'error');
                  }
                },
              });
            }}
          />
        </div>
        {channelId && classId && isPrivateChannel && (
          <ChannelMembersModal
            isOpen={isMemberModalOpen}
            channelId={channelId}
            classId={classId}
            canEdit={canManage}
            onClose={() => setIsMemberModalOpen(false)}
          />
        )}
      </div>
    );
  }

  return (
    <CustomEmojiProvider classId={classId}>
    <div className="flex h-full">
      <div
        className="relative flex flex-1 flex-col min-w-0"
        {...mainDrop.dropHandlers}
      >
        {/* 파일 드래그 시 채팅 영역 전체 드롭존 오버레이 — 어디에 놓아도 안정적으로 업로드 */}
        {mainDrop.isDragOver && (
          <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-orange-500/10 backdrop-blur-sm">
            <div className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-orange-500/60 bg-surface-panel/90 px-8 py-6 text-orange-700 dark:text-orange-300">
              <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              <span className="text-sm font-semibold">파일을 놓아주세요</span>
            </div>
          </div>
        )}
        {/* 채널 헤더 — 모바일: 햄버거+채널명+액션 1단 통합 / 데스크톱: 채널명·설명+액션 기존 유지 */}
        {/* embedded(강의 옆 임베드)면 헤더 chrome 전체 숨김 */}
        {!embedded && (
        <div className="flex items-center gap-2 border-b border-border dark:border-white/10 px-3 sm:px-4 py-1.5 sm:py-2 h-12 md:border-border-strong dark:md:border-border-strong dark:md:shadow-[0_1px_3px_rgba(0,0,0,0.2)]">
          {/* 모바일 전용: 햄버거 버튼 */}
          {onOpenSidebar && (
            <button
              onClick={onOpenSidebar}
              className="md:hidden shrink-0 rounded-lg p-2.5 text-muted-foreground hover:bg-hover hover:text-foreground-strong"
              aria-label="메뉴 열기"
            >
              <Menu size={20} />
            </button>
          )}
          {/* 모바일 전용: 채널/DM 이름 (DM 외에는 탭 시 상세 모달 — 모바일은 hover 케밥 도달 불가) */}
          {channelType !== 'DM' && onOpenChannelDetail ? (
            <button
              type="button"
              onClick={onOpenChannelDetail}
              className="md:hidden flex-1 min-w-0 truncate text-left text-sm font-medium text-foreground-strong"
              title="채널 정보"
            >
              {channelType === 'ANNOUNCEMENT'
                ? channelName ?? ''
                : channelName ? `# ${channelName}` : '#'}
            </button>
          ) : (
            <span className="md:hidden flex-1 min-w-0 truncate text-sm font-medium text-foreground-strong">
              {channelType === 'DM'
                ? `@ ${channelName ?? ''}`
                : channelType === 'ANNOUNCEMENT'
                  ? channelName ?? ''
                  : channelName ? `# ${channelName}` : '#'}
            </span>
          )}
          {/* 데스크톱 전용: 채널명·즐겨찾기·설명 */}
          <div className="hidden md:flex flex-1 items-center gap-3 min-w-0">
            <div className="flex items-center gap-1.5 text-base font-bold text-foreground-strong shrink-0">
              {channelType === 'DM' ? (
                dmOtherUserId ? (
                  <button
                    type="button"
                    onClick={(e) => setProfilePopup({
                      userId: dmOtherUserId,
                      userName: channelName ?? '',
                      userAvatarUrl: dmOtherUserAvatarUrl ?? null,
                      userRole: '',
                      position: { x: e.clientX, y: e.clientY },
                    })}
                    className="rounded px-1 -mx-1 hover:bg-foreground-strong/[0.06] dark:hover:bg-white/10 hover:underline"
                    title="프로필 보기"
                  >
                    @ {channelName}
                  </button>
                ) : (
                  <span>@ {channelName}</span>
                )
              ) : channelType === 'ANNOUNCEMENT' ? (
                <>
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="text-amber-700 dark:text-amber-400"
                  >
                    <path d="M3 11l18-5v12L3 14v-3z" />
                    <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
                  </svg>
                  {onOpenChannelDetail ? (
                    <button type="button" onClick={onOpenChannelDetail} className="rounded px-1 -mx-1 text-amber-700 dark:text-amber-300 hover:bg-foreground-strong/[0.06] dark:hover:bg-white/10 truncate" title="채널 정보">
                      {channelName}
                    </button>
                  ) : (
                    <span className="text-amber-700 dark:text-amber-300">{channelName}</span>
                  )}
                  <span className="ml-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                    공지
                  </span>
                </>
              ) : (
                <>
                  {isPrivateChannel && (
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      className="text-subtle-foreground"
                    >
                      <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                  )}
                  {onOpenChannelDetail ? (
                    <button
                      type="button"
                      onClick={onOpenChannelDetail}
                      className="rounded px-1 -mx-1 hover:bg-foreground-strong/[0.06] dark:hover:bg-white/10 truncate"
                      title="채널 정보"
                    >
                      {channelName ? `# ${channelName}` : '#'}
                    </button>
                  ) : (
                    <span>{channelName ? `# ${channelName}` : '#'}</span>
                  )}
                </>
              )}
            </div>
            {(channelType === 'TEXT' || channelType === 'ANNOUNCEMENT') && onToggleFavorite && (
              <Tooltip text={isFavorited ? '즐겨찾기 해제' : '즐겨찾기'}>
                <button
                  onClick={onToggleFavorite}
                  className={`rounded p-1 transition-colors hover:bg-control ${
                    isFavorited ? 'text-yellow-400' : 'text-foreground-bright hover:text-yellow-400'
                  }`}
                  aria-pressed={isFavorited}
                  aria-label={isFavorited ? '즐겨찾기 해제' : '즐겨찾기'}
                >
                  <Star size={16} fill={isFavorited ? 'currentColor' : 'none'} />
                </button>
              </Tooltip>
            )}
            {channelDescription && channelType !== 'DM' && (
              <>
                <div className="hidden md:block h-4 w-px bg-control shrink-0" />
                <span
                  className="hidden md:block truncate text-xs text-subtle-foreground cursor-default"
                  title={channelDescription ?? undefined}
                >
                  {channelDescription}
                </span>
              </>
            )}
          </div>
          {channelId && (
            <div className="flex items-center gap-0.5 md:gap-1 shrink-0">
              {/* 데스크톱: 아이콘 행 (모바일은 아래 케밥 하나로 통합) */}
              <div className={`${compactActions ? 'hidden' : 'hidden md:flex'} items-center gap-1`}>
              {onSearchOpen && (
                <Tooltip text="검색 (Ctrl+K)">
                  <button
                    onClick={onSearchOpen}
                    className="hidden md:flex items-center gap-1.5 rounded-lg bg-hover/60 px-2.5 py-1.5 text-xs text-subtle-foreground hover:bg-control hover:text-hover-foreground transition-colors"
                    aria-label="검색"
                  >
                    <Search size={14} />
                    <span>검색</span>
                    <kbd className="ml-1 rounded bg-control/80 px-1 py-0.5 text-[10px] leading-none text-subtle-foreground">
                      ⌘K
                    </kbd>
                  </button>
                </Tooltip>
              )}
              <Tooltip text="내 멘션">
                <button
                  onClick={toggleMentionInbox}
                  className={`relative rounded-lg p-2.5 md:p-1.5 transition-colors ${isMentionInboxOpen ? 'text-orange-600 dark:text-orange-400' : 'text-subtle-foreground hover:text-hover-foreground'}`}
                  aria-label={hasUnreadNotifications ? '내 멘션 (새 알림 있음)' : '내 멘션'}
                >
                  <AtSign size={16} />
                  {hasUnreadNotifications && (
                    <span className="absolute right-1 top-1 md:right-0.5 md:top-0.5 h-2 w-2 rounded-full bg-[#f04747] ring-2 ring-surface-panel dark:ring-canvas" aria-hidden />
                  )}
                </button>
              </Tooltip>
              <ChannelNotifBellMenu channelId={channelId} isDm={channelType === 'DM'} />
              <Tooltip text="고정된 메시지">
                <button
                  onClick={togglePinPanel}
                  className={`rounded-lg p-2.5 md:p-1.5 transition-colors ${isPinPanelOpen ? 'text-orange-600 dark:text-orange-400' : 'text-subtle-foreground hover:text-hover-foreground'}`}
                  aria-label="고정된 메시지"
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M12 17v5" />
                    <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
                  </svg>
                </button>
              </Tooltip>
              <Tooltip text="스레드">
                <button
                  onClick={toggleThreadListPanel}
                  className={`rounded-lg p-2.5 md:p-1.5 transition-colors ${isThreadListOpen ? 'text-orange-600 dark:text-orange-400' : 'text-subtle-foreground hover:text-hover-foreground'}`}
                  aria-label="스레드"
                >
                  <MessagesSquare size={16} />
                </button>
              </Tooltip>
              {channelType !== 'DM' && (
                <Tooltip text="멤버 목록">
                  <button
                    onClick={toggleMemberPanel}
                    className={`rounded-lg p-2.5 md:p-1.5 transition-colors ${isMemberPanelOpen ? 'text-orange-600 dark:text-orange-400' : 'text-subtle-foreground hover:text-hover-foreground'}`}
                    aria-label="멤버 목록"
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                      <circle cx="9" cy="7" r="4" />
                      <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                    </svg>
                  </button>
                </Tooltip>
              )}
              {/* 그룹 관리는 클래스 설정 모달의 '그룹' 탭으로 이동됨 */}
              </div>
              {/* 모바일/임베드: 내 알림(@)을 케밥 밖으로 — 점이 상시 보이게 (TASK-6159) */}
              <button
                onClick={toggleMentionInbox}
                className={`${compactActions ? '' : 'md:hidden'} relative rounded-lg p-2.5 transition-colors ${isMentionInboxOpen ? 'text-orange-600 dark:text-orange-400' : 'text-muted-foreground hover:bg-hover hover:text-foreground-strong'}`}
                aria-label={hasUnreadNotifications ? '내 멘션 (새 알림 있음)' : '내 멘션'}
              >
                <AtSign size={16} />
                {hasUnreadNotifications && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#f04747] ring-2 ring-surface-panel dark:ring-canvas" aria-hidden />
                )}
              </button>
              {/* 모바일: 액션 통합 케밥 (검색·알림·고정·스레드·멤버) */}
              <div className={compactActions ? '' : 'md:hidden'}>
                <ChatHeaderActionsMenu
                  channelId={channelId}
                  isDm={channelType === 'DM'}
                  showMembers={channelType !== 'DM'}
                  active={{ pin: isPinPanelOpen, thread: isThreadListOpen, members: isMemberPanelOpen }}
                  onSearch={onSearchOpen}
                  onTogglePin={togglePinPanel}
                  onToggleThread={toggleThreadListPanel}
                  onToggleMembers={toggleMemberPanel}
                />
              </div>
            </div>
          )}
        </div>
        )}
        {headerBanner}

        {/* 모바일 통화 바 슬롯 — MobileCallBar가 portal로 채움. 통화 중에만 채워지고 비면 숨김. 데스크톱은 미사용. */}
        <div id="mobile-callbar-slot" className="md:hidden empty:hidden" />

        <MessageList
          channelId={channelId}
          classId={classId}
          messages={messages}
          isLoading={isLoading}
          fetchError={fetchError}
          onRetryLoad={retryLoad}
          currentUserId={userId}
          currentUserName={userName}
          currentUserRole={userRole}
          onEdit={editMessage}
          onDelete={deleteMessage}
          onOpenThread={embedded ? undefined : handleOpenThreadFromMessage}
          onSendDM={handleSendDm}
          onMention={handleMention}
          onUserMentionClick={handleUserMentionClick}
          onGroupMentionClick={handleGroupMentionClick}
          onChannelMentionClick={handleChannelMentionClick}
          getUserStatus={getUserStatus}
          onLoadMore={loadMore}
          hasMore={hasMore}
          onReply={setReplyTo}
          onJumpToMessage={handleJumpToMessage}
          targetMessageId={localScrollTarget ?? targetMessageId}
          scrollNonce={scrollNonce}
          bottomInsetPx={voiceBarInset}
          onRetry={retryMessage}
          onDismissFailed={dismissFailedMessage}
          canPin={canManagePins}
        />

        {/* 답장 대상 표시 */}
        {replyTo && (
          <div className="flex items-center gap-2 border-t border-border-strong bg-surface-panel/80 px-4 py-1.5">
            <div className="h-0.5 w-4 rounded bg-orange-500" />
            <span className="text-xs text-muted-foreground">
              <span className="font-medium text-orange-600 dark:text-orange-400">{replyTo.userName}</span>
              <span className="ml-1 text-subtle-foreground">에게 답장 중</span>
            </span>
            <span className="flex-1 truncate text-xs text-faint-foreground">{mentionLinksToPlainText(replyTo.content)}</span>
            <button onClick={() => setReplyTo(null)} className="text-subtle-foreground hover:text-foreground-strong">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        {/* 입력 영역 — 음성 컨트롤 바는 입력창 위에 떠서(floating) 채팅 높이를 줄이지 않는다 */}
        <div className="relative">
          {/* 타이핑 인디케이터 — 입력창 바로 위 absolute 플로팅(레이아웃 비점유 → 표시/해제 시
              스크롤 안 밀림, 가로 잘림 없음). 메시지 위에 살짝 겹쳐 bg-canvas로 가독성 확보. */}
          {typingText && (
            <div className="pointer-events-none absolute inset-x-0 bottom-full z-20 flex h-6 items-center gap-1.5 bg-canvas/95 px-4 animate-fade-in">
              <span className="flex shrink-0 gap-0.5">
                <span className="h-1.5 w-1.5 animate-dot-bounce rounded-full bg-orange-400/70" style={{ animationDelay: '0ms' }} />
                <span className="h-1.5 w-1.5 animate-dot-bounce rounded-full bg-orange-400/70" style={{ animationDelay: '200ms' }} />
                <span className="h-1.5 w-1.5 animate-dot-bounce rounded-full bg-orange-400/70" style={{ animationDelay: '400ms' }} />
              </span>
              <span className="min-w-0 truncate text-xs text-subtle-foreground">{typingText}</span>
            </div>
          )}
          {/* 음성 통화 컨트롤 바 슬롯 — VoiceControlBar가 portal로 채운다. 입력창 위 오버레이라
              레이아웃 높이를 차지하지 않음(이전엔 in-flow라 채팅이 잘렸음). 비어있으면 숨김. */}
          {showVoiceControlSlot && (
            <div ref={vcSlotRef} id="vc-controls-slot" className="pointer-events-none absolute inset-x-0 bottom-full z-30 flex justify-center empty:hidden px-3 pb-2" />
          )}

          {channelType === 'ANNOUNCEMENT' &&
          !isLectureModerator(classRole) &&
          session?.user?.role !== 'ADMIN' ? (
            <div className="border-t border-border-strong px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))]">
              <div className="flex items-center justify-center gap-2 rounded-lg bg-input-bg/50 px-4 py-3 text-xs text-muted-foreground">
                <Megaphone size={14} className="shrink-0 text-subtle-foreground" />
                <span>공지 채널 · 강사·보조강사·매니저만 게시할 수 있어요</span>
              </div>
            </div>
          ) : (
            <ChatInput
              ref={chatInputRef}
              onSend={async (content, attachments, mentionedUserIds) => {
                const options = {
                  ...(mentionedUserIds ? { mentionedUserIds } : {}),
                  ...(replyTo ? { replyToId: replyTo.id } : {}),
                };
                await sendMessage(
                  content,
                  attachments,
                  Object.keys(options).length ? options : undefined,
                );
                setReplyTo(null);
              }}
              onTyping={emitTyping}
              onTypingStop={emitTypingStop}
              disabled={!channelId}
              classId={classId}
              channelId={channelId}
              channelName={channelName}
              channelType={channelType}
            />
          )}
        </div>
      </div>

      {!embedded && (threadMessage || threadByIdTarget) && (
        <ThreadPanel
          parentMessage={threadMessage ?? undefined}
          parentMessageId={threadByIdTarget?.parentId}
          highlightReplyId={threadHighlightReplyId ?? undefined}
          currentUserId={userId}
          classId={classId}
          channelName={channelName}
          channelType={channelType}
          canPin={canManagePins}
          onClose={() => {
            setThreadMessage(null); setThreadByIdTarget(null); setThreadHighlightReplyId(null);
            if (threadReturnToList) setIsThreadListOpen(true);
            setThreadReturnToList(false);
          }}
          onUserMentionClick={handleUserMentionClick}
          onGroupMentionClick={handleGroupMentionClick}
          onChannelMentionClick={handleChannelMentionClick}
          getUserStatus={getUserStatus}
          onSendDM={handleSendDm}
          onMention={handleMention}
        />
      )}

      {channelId && (
        <PinPanel
          channelId={channelId}
          isOpen={!embedded && isPinPanelOpen}
          onClose={() => setIsPinPanelOpen(false)}
          onUserMentionClick={handleUserMentionClick}
          onGroupMentionClick={handleGroupMentionClick}
          onChannelMentionClick={handleChannelMentionClick}
          canManage={canManagePins}
          onJump={(msgId) => { if (channelId) onMentionNavigate?.({ channelId, messageId: msgId, classId, isDirectMessage: channelType === 'DM' }); }}
        />
      )}

      {channelId && (
        <ThreadListPanel
          channelId={channelId}
          isOpen={!embedded && isThreadListOpen}
          onClose={() => setIsThreadListOpen(false)}
          unreadParentIds={unreadThreadParentIds}
          onOpenThread={(parentId) => {
            // 스레드 목록 선택 → 스레드 패널로 바로 넘어가지 않고 채팅창에서 해당 부모 메시지 위치로
            // 스크롤·하이라이트만(TASK-6191). 스레드 열람은 그 메시지의 '답글' 표시 탭으로.
            setIsThreadListOpen(false);
            setLocalScrollTarget(parentId);
            setScrollNonce((n) => n + 1);
          }}
          onUserMentionClick={handleUserMentionClick}
          onGroupMentionClick={handleGroupMentionClick}
          onChannelMentionClick={handleChannelMentionClick}
        />
      )}

      {/* 알림 받은 편지함 (멘션 + 스레드 답글) */}
      <NotificationInbox
        isOpen={!embedded && isMentionInboxOpen}
        onClose={() => setIsMentionInboxOpen(false)}
        onNavigate={onMentionNavigate}
        threadNotifications={scopedThreadNotifications}
        currentClassId={effectiveClassId}
        onMarkRead={onMarkThreadRead ?? (async () => {})}
        onMarkAllRead={onMarkAllThreadRead ?? (async () => {})}
      />

      {/* 멤버 목록 패널 */}
      {classId && (
        <MemberPanel
          classId={classId}
          isOpen={!embedded && isMemberPanelOpen}
          currentUserId={userId}
          currentUserRole={session?.user?.role === 'ADMIN' ? 'ADMIN' : (classRole ?? 'STUDENT')}
          getUserStatus={getUserStatus ?? (() => 'offline')}
          onClose={() => setIsMemberPanelOpen(false)}
          onMemberClick={(uid, name, role, avatarUrl, e) => {
            setProfilePopup({
              userId: uid,
              userName: name,
              userAvatarUrl: avatarUrl,
              userRole: role,
              position: { x: e.clientX, y: e.clientY },
            });
          }}
          channelId={channelId ?? undefined}
          isPrivateChannel={isPrivateChannel}
          canManageChannel={canManage}
          onManageClick={() => setIsMemberModalOpen(true)}
          refreshSignal={isMemberModalOpen}
        />
      )}

      {/* 프로필 팝업 (멤버 클릭 또는 @사용자 멘션 클릭 시) */}
      {profilePopup && (
        <UserProfilePopup
          userId={profilePopup.userId}
          userName={profilePopup.userName}
          userAvatarUrl={profilePopup.userAvatarUrl}
          userRole={profilePopup.userRole}
          userStatus={getUserStatus?.(profilePopup.userId)}
          currentUserId={userId}
          position={profilePopup.position}
          onClose={() => setProfilePopup(null)}
          onSendDM={handleSendDm}
          onMention={handleMention}
        />
      )}

      {/* 그룹 멘션 팝업 (그룹 칩 클릭 시 — id 임베드/레거시 @@slug 모두) */}
      {groupPopup && classId && (
        <GroupMentionPopup
          classId={classId}
          token={groupPopup.token}
          position={groupPopup.position}
          onClose={() => setGroupPopup(null)}
          canManage={canManage}
          onMemberClick={handleUserMentionClick}
        />
      )}

      {channelId && classId && isPrivateChannel && (
        <ChannelMembersModal
          isOpen={isMemberModalOpen}
          channelId={channelId}
          classId={classId}
          canEdit={session?.user?.role === 'ADMIN' || isManagementRole(classRole)}
          onClose={() => setIsMemberModalOpen(false)}
        />
      )}
    </div>
    {confirmState && (
      <ConfirmDialog
        message={confirmState.message}
        confirmLabel={confirmState.confirmLabel}
        onConfirm={confirmState.onConfirm}
        onCancel={() => setConfirmState(null)}
      />
    )}
    </CustomEmojiProvider>
  );
}
