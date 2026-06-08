'use client';

import { useState, useRef, useEffect, useMemo, useCallback, memo } from 'react';
import { MessageSquare, Pencil, Pin, Trash2, Copy, Link2, UserX, Flag, MoreHorizontal, SmilePlus, CornerUpLeft } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { PortalPopover } from '@/components/ui/PortalPopover';
import type { MessageDto } from '@campfire/shared';
import { ROLE_LABELS, type ClassRole } from '@campfire/shared';
import { MarkdownContent } from './MarkdownContent';
import { LinkPreview, extractFirstUrl } from './LinkPreview';
import { FileAttachment } from './FileAttachment';
import { ReactionBar } from './ReactionBar';
import { PollCard } from './PollCard';
import { EmojiPickerButton } from './EmojiPicker';
import { useMentionData } from '../hooks/useMentionData';
import {
  buildMessageLink,
  canDeleteMessage,
  computeEditedContent,
  findLastOwnEditableMessage,
  formatDate,
  formatFullDateTime,
  formatRelativeTime,
  formatReplyCountLabel,
  formatThreadLastReply,
  formatTime,
  formatTimeShort,
  getEditTextareaRows,
  contentMentionsCurrentUser,
  getMessageDisplayName,
  getMessageItemContainerClassName,
  getRoleBadgeClass,
  getRoleColorClass,
  INITIAL_SKELETON_COUNT,
  isMessageEdited,
  isNearBottom,
  isNewMessageAppend,
  isSameGroup,
  MESSAGE_HIGHLIGHT_DURATION_MS,
  MOBILE_LONG_PRESS_DURATION_MS,
  needsDateSeparator,
  pickInitialSeenBoundaryId,
  scrollDedupeKey,
  initScrollSettle,
  stepScrollSettle,
  shouldShowNewLine,
  shouldShowRoleBadge,
  shouldShowScrollButton,
  shouldTriggerLoadMore,
} from './_lib';
import {
  isFailedMessageId,
  isOptimisticMessageId,
} from '../hooks/_lib';
import { ClickableUser } from '@/components/ui/UserProfilePopup';
import { Avatar } from '@/components/ui/Avatar';
import { useToast } from '@/components/ui/Toast';
import { useBlockStore } from '../blockStore';
import { ReportModal } from './ReportModal';
import { hapticLight, isNativeMobile, pushBackHandler } from '@/lib/mobile-bridge';

interface MessageListProps {
  messages: MessageDto[];
  isLoading: boolean;
  currentUserId: string;
  currentUserName?: string;
  currentUserRole: string;
  channelId?: string | null;
  classId?: string | null;
  onEdit: (messageId: string, content: string) => void;
  onDelete: (messageId: string) => void;
  onOpenThread?: (message: MessageDto) => void;
  onSendDM?: (userId: string) => void;
  onMention?: (userName: string) => void;
  /** @사용자 멘션 클릭 시 — 프로필 팝업 노출용 */
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  /** @@그룹 멘션 클릭 시 — 그룹 팝업 노출용 */
  onGroupMentionClick?: (token: string, e: React.MouseEvent) => void;
  /** #채널 멘션 클릭 시 — 해당 채널로 이동 */
  onChannelMentionClick?: (channelId: string) => void;
  getUserStatus?: (userId: string) => string;
  onLoadMore?: () => void;
  hasMore?: boolean;
  onReply?: (message: MessageDto) => void;
  /** 답장 인용 클릭 시 원본 메시지로 점프 — 기존 targetMessageId/scrollNonce 파이프라인 재사용 */
  onJumpToMessage?: (messageId: string) => void;
  targetMessageId?: string | null;
  scrollNonce?: number;
  /** 하단에 떠 있는 음성 컨트롤바 높이만큼 메시지 목록 끝에 여백 확보 — 최신 메시지가 바에 가리지 않게 */
  bottomInsetPx?: number;
  onRetry?: (failedId: string) => void;
  onDismissFailed?: (failedId: string) => void;
  canPin?: boolean;
  /** 초기 fetch 실패 시 true — 빈 채널과 구분된 에러 상태 렌더 */
  fetchError?: boolean;
  /** fetchError 상태에서 재시도 버튼 클릭 시 호출 */
  onRetryLoad?: () => void;
}

const noop = () => {};

/**
 * el을 부드럽게 가운데로 스크롤하고, 스크롤이 "정착"하면(scrollTop이 3프레임 연속 안정) onArrive 호출.
 * scrollend 이벤트는 Safari 17.4+/구형 WebView 미지원이라, rAF 폴링으로 브라우저·WebView 무관하게 감지.
 * 무한 폴링 방지 위해 timeoutMs(기본 1500) 가드 — 타임아웃 시에도 onArrive 1회 호출.
 * 반환: 취소 함수(언마운트/재점프 시 호출).
 */
function scrollToCenterAndWait(
  el: HTMLElement,
  container: HTMLElement,
  onArrive: () => void,
  timeoutMs = 1500,
): () => void {
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  let rafId = 0;
  let done = false;
  // 도착 판정은 순수 로직(initScrollSettle/stepScrollSettle)에 위임 — smooth-scroll 시작 지연으로
  // 출발 시점을 도착으로 오판(premature-stable)하지 않도록 "이동 관찰 또는 minSettleMs 경과" 가드 포함.
  let settle = initScrollSettle(container.scrollTop, performance.now());
  const finish = () => {
    if (done) return;
    done = true;
    onArrive();
  };
  const tick = () => {
    const { state, arrived } = stepScrollSettle(settle, container.scrollTop, performance.now(), { timeoutMs });
    settle = state;
    if (arrived) { finish(); return; }
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
  return () => { done = true; cancelAnimationFrame(rafId); };
}

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '😮', '😢'] as const;

const MessageItem = memo(function MessageItem({
  msg,
  isGroupStart,
  showDateSep,
  currentUserId,
  currentUserName,
  currentUserRole,
  onEdit,
  onDelete,
  onOpenThread,
  onSendDM,
  onMention,
  onUserMentionClick,
  onGroupMentionClick,
  onChannelMentionClick,
  getUserStatus,
  onReply,
  onJumpToMessage,
  isHighlighted,
  onRetry,
  onDismissFailed,
  editRequested,
  onEditRequestHandled,
  canPin,
  classId,
  myGroupSlugs,
  myGroupIds,
}: {
  msg: MessageDto;
  isGroupStart: boolean;
  showDateSep: boolean;
  currentUserId: string;
  currentUserName?: string;
  currentUserRole: string;
  onEdit: (messageId: string, content: string) => void;
  onDelete: (messageId: string) => void;
  onOpenThread?: (message: MessageDto) => void;
  onSendDM?: (userId: string) => void;
  onMention?: (userName: string) => void;
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  onGroupMentionClick?: (token: string, e: React.MouseEvent) => void;
  onChannelMentionClick?: (channelId: string) => void;
  getUserStatus?: (userId: string) => string;
  onReply?: (message: MessageDto) => void;
  onJumpToMessage?: (messageId: string) => void;
  isHighlighted?: boolean;
  onRetry?: (failedId: string) => void;
  onDismissFailed?: (failedId: string) => void;
  editRequested?: boolean;
  onEditRequestHandled?: () => void;
  canPin: boolean;
  classId?: string | null;
  /** 현재 사용자가 속한 그룹 slug 목록 — 레거시 @@slug 멘션 강조 판정용. */
  myGroupSlugs?: string[];
  /** 현재 사용자가 속한 그룹 id 목록 — 신규 id 임베드(group:id) 멘션 강조 판정용. */
  myGroupIds?: string[];
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState(msg.content);
  const [isPinning, setIsPinning] = useState(false);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const { toast } = useToast();
  const firstUrl = useMemo(() => extractFirstUrl(msg.content), [msg.content]);
  const isOptimistic = isOptimisticMessageId(msg.id);
  const isFailed = isFailedMessageId(msg.id);
  const isOwner = msg.userId === currentUserId;
  // 본인이 멘션된 메시지 강조(디스코드식). 본인 메시지는 제외(@all/자기멘션 시 자기 메시지 강조 방지).
  const mentionsMe = !isOwner && contentMentionsCurrentUser(msg.content, currentUserId, myGroupSlugs, myGroupIds);
  const canDelete = canDeleteMessage(isOwner, currentUserRole);
  const isEdited = isMessageEdited(msg);
  const isUserBlocked = useBlockStore((s) => s.blockedUserIds.includes(msg.userId));
  const [showReport, setShowReport] = useState(false);
  // 데스크톱 호버 툴바의 ⋯ 더보기(저빈도 액션) 오버플로 메뉴.
  const [showMore, setShowMore] = useState(false);
  const moreBtnRef = useRef<HTMLButtonElement>(null);

  // 발신자 차단/해제 — 낙관적 갱신 + 실패 롤백. 본인 메시지엔 노출 안 함.
  const handleToggleBlock = useCallback(async () => {
    const store = useBlockStore.getState();
    const wasBlocked = store.blockedUserIds.includes(msg.userId);
    if (wasBlocked) store.removeBlock(msg.userId);
    else store.addBlock(msg.userId);
    try {
      const res = wasBlocked
        ? await fetch(`/api/v1/blocks/${msg.userId}`, { method: 'DELETE' })
        : await fetch('/api/v1/blocks', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ blockedId: msg.userId }),
          });
      if (res.ok) {
        toast(wasBlocked ? '차단을 해제했습니다' : '사용자를 차단했습니다', 'success');
      } else {
        if (wasBlocked) store.addBlock(msg.userId);
        else store.removeBlock(msg.userId);
        toast(wasBlocked ? '차단 해제에 실패했습니다' : '차단에 실패했습니다', 'error');
      }
    } catch {
      if (wasBlocked) store.addBlock(msg.userId);
      else store.removeBlock(msg.userId);
      toast('네트워크 오류가 발생했습니다', 'error');
    }
  }, [msg.userId, toast]);

  // ↑키 수정 요청 처리
  useEffect(() => {
    if (editRequested && isOwner && !isEditing) {
      setEditContent(msg.content);
      setIsEditing(true);
      onEditRequestHandled?.();
    }
  }, [editRequested, isOwner, isEditing, msg.content, onEditRequestHandled]);

  useEffect(() => {
    if (isEditing && editRef.current) {
      editRef.current.focus();
      editRef.current.setSelectionRange(editContent.length, editContent.length);
    }
  }, [isEditing]);

  function handleEditSubmit() {
    const next = computeEditedContent(editContent, msg.content);
    if (next !== null) {
      onEdit(msg.id, next);
    }
    setIsEditing(false);
  }

  function handleEditKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleEditSubmit(); }
    if (e.key === 'Escape') { setEditContent(msg.content); setIsEditing(false); }
  }

  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // 네이티브 Android 백버튼 → 액션시트가 열려 있으면 앱 종료 대신 시트만 닫는다.
  useEffect(() => {
    if (!isNativeMobile() || !showMobileMenu) return;
    return pushBackHandler(() => { setShowMobileMenu(false); return true; });
  }, [showMobileMenu]);
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 모바일 롱프레스 → 컨텍스트 메뉴. (이전의 스와이프-답장 제스처는 제거됨 — 답장은 롱프레스 메뉴/hover 메뉴로.)
  function handleTouchStart() {
    if (isOptimistic) return;
    longPressRef.current = setTimeout(() => { hapticLight(); setShowMobileMenu(true); }, MOBILE_LONG_PRESS_DURATION_MS);
  }

  // 이동/종료 시 롱프레스 타이머 취소(스크롤·탭과 충돌 방지).
  function cancelLongPress() {
    if (longPressRef.current) { clearTimeout(longPressRef.current); longPressRef.current = null; }
  }

  return (
    <>
      {showDateSep && (
        <div className="my-4 flex items-center gap-3">
          <div className="flex-1 border-t border-border dark:border-hover" />
          <span className="text-[11px] font-medium text-subtle-foreground">{formatDate(msg.createdAt)}</span>
          <div className="flex-1 border-t border-border dark:border-hover" />
        </div>
      )}
      <div
        id={`msg-${msg.id}`}
        className={getMessageItemContainerClassName({
          isGroupStart,
          hasAttachments: (msg.attachments?.length ?? 0) > 0,
          isOptimistic,
          isFailed,
          isHighlighted: !!isHighlighted,
          mentionsMe,
        })}
        onTouchStart={handleTouchStart}
        onTouchEnd={cancelLongPress}
        onTouchMove={cancelLongPress}
      >
        {/* 데스크톱: hover 메뉴 */}
        {!isOptimistic && !isEditing && (
          <div className={`absolute -top-3.5 right-2 items-center gap-0.5 rounded-lg border border-control/80 bg-popover p-1 shadow-xl z-10 animate-fade-in ${showMore ? 'flex' : 'hidden group-hover:flex group-focus-within:flex'}`}>
            {/* 인라인: 자주 쓰는 액션(반응/답장/스레드). 저빈도 액션은 ⋯ 더보기로. */}
            <EmojiPickerButton onSelect={(emoji) => {
              window.dispatchEvent(new CustomEvent('reaction-toggle-request', { detail: { messageId: msg.id, emoji } }));
            }} />
            <button onClick={() => onReply?.(msg)} className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-control hover:text-foreground-strong" title="답장" aria-label="답장">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>
            </button>
            <button onClick={() => onOpenThread?.(msg)} className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-control hover:text-foreground-strong" title="스레드" aria-label="스레드">
              <MessageSquare size={16} />
            </button>
            <button
              ref={moreBtnRef}
              onClick={() => setShowMore((v) => !v)}
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-control hover:text-foreground-strong"
              title="더보기"
              aria-label="더보기"
              aria-haspopup="menu"
              aria-expanded={showMore}
            >
              <MoreHorizontal size={16} />
            </button>
            <PortalPopover
              open={showMore}
              onClose={() => setShowMore(false)}
              anchorRef={moreBtnRef}
              align="right"
              placement="auto"
              autoFocus
              gap={4}
              panelClassName="w-44 rounded-lg border border-border-strong bg-surface-raised py-1 shadow-xl"
            >
              <div role="menu">
                {isOwner && (
                  <button
                    role="menuitem"
                    onClick={() => { setShowMore(false); setEditContent(msg.content); setIsEditing(true); }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-hover-foreground hover:bg-surface-hover"
                  >
                    <Pencil size={15} /> 수정
                  </button>
                )}
                <button
                  role="menuitem"
                  onClick={() => { setShowMore(false); navigator.clipboard.writeText(msg.content); toast('복사됨', 'success'); }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-hover-foreground hover:bg-surface-hover"
                >
                  <Copy size={15} /> 텍스트 복사
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    setShowMore(false);
                    const link = buildMessageLink(window.location.origin, window.location.pathname, msg.id);
                    navigator.clipboard.writeText(link);
                    toast('메시지 링크 복사됨', 'success');
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-hover-foreground hover:bg-surface-hover"
                >
                  <Link2 size={15} /> 링크 복사
                </button>
                {canPin && (
                  <button
                    role="menuitem"
                    disabled={isPinning}
                    onClick={async () => {
                      setShowMore(false);
                      setIsPinning(true);
                      try {
                        const res = await fetch(`/api/v1/messages/${msg.id}/pin`, { method: 'POST' });
                        if (res.ok) {
                          const json = await res.json() as { data: { action: 'pinned' | 'unpinned' } };
                          toast(json.data.action === 'pinned' ? '메시지를 고정했습니다' : '고정을 해제했습니다', 'success');
                        } else {
                          toast('핀을 변경할 수 없습니다', 'error');
                        }
                        window.dispatchEvent(new CustomEvent('pin-toggle-request', { detail: { channelId: msg.channelId } }));
                      } finally {
                        setIsPinning(false);
                      }
                    }}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-surface-hover disabled:opacity-50 disabled:cursor-not-allowed ${msg.pinnedAt ? 'text-orange-600 dark:text-orange-400' : 'text-hover-foreground'}`}
                  >
                    <Pin size={15} /> {msg.pinnedAt ? '고정 해제' : '고정'}
                  </button>
                )}
                {!isOwner && (
                  <button
                    role="menuitem"
                    onClick={() => { setShowMore(false); void handleToggleBlock(); }}
                    className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] hover:bg-surface-hover ${isUserBlocked ? 'text-orange-600 dark:text-orange-400' : 'text-hover-foreground'}`}
                  >
                    <UserX size={15} /> {isUserBlocked ? '이 사용자 차단 해제' : '이 사용자 차단'}
                  </button>
                )}
                {!isOwner && classId && (
                  <button
                    role="menuitem"
                    onClick={() => { setShowMore(false); setShowReport(true); }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-hover-foreground hover:bg-surface-hover"
                  >
                    <Flag size={15} /> 신고
                  </button>
                )}
                {canDelete && (
                  <>
                    <div className="my-1 border-t border-border-strong" />
                    <button
                      role="menuitem"
                      onClick={() => { setShowMore(false); setConfirmingDelete(true); }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30"
                    >
                      <Trash2 size={15} /> 삭제
                    </button>
                  </>
                )}
              </div>
            </PortalPopover>
          </div>
        )}

        {/* 모바일: 롱프레스 바텀 시트 */}
        {showMobileMenu && !isOptimistic && (
          <>
            {/* 반투명 전체화면 배경 — 탭하면 닫힘 */}
            <div className="fixed inset-0 z-40 bg-black/50" onClick={() => setShowMobileMenu(false)} />
            {/* 바텀 시트 */}
            <div className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl bg-surface-panel shadow-2xl pb-[env(safe-area-inset-bottom)] animate-slide-up-sheet">
              {/* 상단 그래버 바 */}
              <div className="flex justify-center pt-3 pb-1">
                <div className="h-1 w-10 rounded-full bg-control-strong" />
              </div>
              {/* 퀵 리액션 행 */}
              <div className="flex items-center justify-between gap-1 px-3 py-2 border-b border-control/50">
                {QUICK_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    onClick={() => {
                      window.dispatchEvent(new CustomEvent('reaction-toggle-request', { detail: { messageId: msg.id, emoji } }));
                      setShowMobileMenu(false);
                    }}
                    className="flex h-11 w-11 items-center justify-center rounded-full text-2xl active:bg-control/50"
                    aria-label={`${emoji} 리액션`}
                  >
                    {emoji}
                  </button>
                ))}
                {/* 전체 이모지 피커 — 빠른 6개 외 임의 이모지 선택(데스크톱 EmojiPickerButton 재사용, z-201로 시트 위에 열림) */}
                <EmojiPickerButton
                  onSelect={(emoji) => {
                    window.dispatchEvent(new CustomEvent('reaction-toggle-request', { detail: { messageId: msg.id, emoji } }));
                    setShowMobileMenu(false);
                  }}
                  className="flex h-11 w-11 items-center justify-center rounded-full text-hover-foreground active:bg-control/50"
                  title="이모지 더보기"
                >
                  <SmilePlus size={22} />
                </EmojiPickerButton>
              </div>
              {/* 액션 목록 */}
              <div className="flex flex-col py-2 max-h-[85dvh] overflow-y-auto">
                <button
                  onClick={() => { onReply?.(msg); setShowMobileMenu(false); }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-foreground-bright active:bg-control/50"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>
                  답장
                </button>
                {isOwner && (
                  <button
                    onClick={() => { setEditContent(msg.content); setIsEditing(true); setShowMobileMenu(false); }}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-foreground-bright active:bg-control/50"
                  >
                    <Pencil size={18} /> 수정
                  </button>
                )}
                <button
                  onClick={() => { navigator.clipboard.writeText(msg.content); toast('복사됨', 'success'); setShowMobileMenu(false); }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-foreground-bright active:bg-control/50"
                >
                  <Copy size={18} /> 텍스트 복사
                </button>
                <button
                  onClick={() => {
                    const link = buildMessageLink(window.location.origin, window.location.pathname, msg.id);
                    navigator.clipboard.writeText(link); toast('링크 복사됨', 'success'); setShowMobileMenu(false);
                  }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-foreground-bright active:bg-control/50"
                >
                  <Link2 size={18} /> 링크 복사
                </button>
                {canPin && (
                  <button
                    disabled={isPinning}
                    onClick={async () => {
                      setIsPinning(true);
                      try {
                        const res = await fetch(`/api/v1/messages/${msg.id}/pin`, { method: 'POST' });
                        if (res.ok) {
                          const json = await res.json() as { data: { action: 'pinned' | 'unpinned' } };
                          toast(json.data.action === 'pinned' ? '메시지를 고정했습니다' : '고정을 해제했습니다', 'success');
                        } else {
                          toast('핀을 변경할 수 없습니다', 'error');
                        }
                        window.dispatchEvent(new CustomEvent('pin-toggle-request', { detail: { channelId: msg.channelId } }));
                      } finally {
                        setIsPinning(false);
                      }
                      setShowMobileMenu(false);
                    }}
                    className={`flex w-full items-center gap-3 px-4 py-3 text-left text-sm active:bg-control/50 disabled:opacity-50 ${msg.pinnedAt ? 'text-orange-600 dark:text-orange-400' : 'text-foreground-bright'}`}
                  >
                    <Pin size={18} /> {msg.pinnedAt ? '고정 해제' : '고정'}
                  </button>
                )}
                <button
                  onClick={() => { onOpenThread?.(msg); setShowMobileMenu(false); }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-foreground-bright active:bg-control/50"
                >
                  <MessageSquare size={18} /> 스레드
                </button>
                {!isOwner && (
                  <button
                    onClick={() => { void handleToggleBlock(); setShowMobileMenu(false); }}
                    className={`flex w-full items-center gap-3 px-4 py-3 text-left text-sm active:bg-control/50 ${isUserBlocked ? 'text-orange-600 dark:text-orange-400' : 'text-foreground-bright'}`}
                  >
                    <UserX size={18} /> {isUserBlocked ? '이 사용자 차단 해제' : '이 사용자 차단'}
                  </button>
                )}
                {!isOwner && classId && (
                  <button
                    onClick={() => { setShowReport(true); setShowMobileMenu(false); }}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-foreground-bright active:bg-control/50"
                  >
                    <Flag size={18} /> 신고
                  </button>
                )}
                {canDelete && (
                  <>
                    <div className="mx-4 my-1 border-t border-control/50" />
                    <button
                      onClick={() => { setShowMobileMenu(false); setConfirmingDelete(true); }}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-red-600 dark:text-red-400 active:bg-control/50"
                    >
                      <Trash2 size={18} /> 삭제
                    </button>
                  </>
                )}
              </div>
            </div>
          </>
        )}

        {/* 삭제 확인 — 모바일(바텀시트 오탭 방지) 및 데스크톱 공통. */}
        {confirmingDelete && (
          <ConfirmDialog
            message="이 메시지를 삭제할까요?"
            confirmLabel="삭제"
            cancelLabel="취소"
            onConfirm={() => { hapticLight(); onDelete(msg.id); setConfirmingDelete(false); }}
            onCancel={() => setConfirmingDelete(false)}
          />
        )}

        {showReport && classId && (
          <ReportModal
            open
            onClose={() => setShowReport(false)}
            targetType="MESSAGE"
            targetUserId={msg.userId}
            targetMessageId={msg.id}
            classId={classId}
          />
        )}

        <div className="flex gap-3">
          <div className="w-10 flex-shrink-0">
            {isGroupStart ? (
              <ClickableUser userId={msg.userId} userName={getMessageDisplayName(msg.userName)} userAvatarUrl={msg.userAvatarUrl} userRole={msg.userRole ?? undefined} isBot={msg.isBot} userStatus={getUserStatus?.(msg.userId)} currentUserId={currentUserId} onSendDM={onSendDM ?? noop} onMention={onMention ?? noop}>
                <Avatar userId={msg.userId} name={getMessageDisplayName(msg.userName)} avatarUrl={msg.userAvatarUrl} size="md" />
              </ClickableUser>
            ) : (
              <div className="flex h-full items-center justify-center">
                <span className="hidden whitespace-nowrap text-[10px] text-faint-foreground group-hover:block" title={formatTime(msg.createdAt)}>{formatTimeShort(msg.createdAt)}</span>
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            {msg.replyTo && (
              msg.replyTo.isDeleted ? (
                <div className="mb-0.5 flex items-center gap-1 text-xs text-subtle-foreground">
                  <CornerUpLeft size={13} className="shrink-0" />
                  <span className="truncate">삭제된 메시지</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onJumpToMessage?.(msg.replyTo!.id)}
                  className="mb-0.5 flex w-full items-center gap-1 text-left text-xs text-muted-foreground hover:text-foreground-strong"
                >
                  <CornerUpLeft size={13} className="shrink-0 text-subtle-foreground" />
                  <span className="shrink-0 font-medium text-orange-600 dark:text-orange-400 hover:underline">{msg.replyTo.userName}</span>
                  {msg.replyTo.hasAttachment && <span className="shrink-0">📎</span>}
                  <span className="truncate">{msg.replyTo.preview}</span>
                </button>
              )
            )}
            {msg.pinnedAt && (
              <div className="mb-0.5 flex items-center gap-1 text-[10px] font-medium text-orange-600/80 dark:text-orange-400/80">
                <Pin size={10} className="fill-current" /> 고정된 메시지
              </div>
            )}
            {isGroupStart && (
              <div className="flex items-center gap-1.5 min-w-0">
                <ClickableUser userId={msg.userId} userName={getMessageDisplayName(msg.userName)} userAvatarUrl={msg.userAvatarUrl} userRole={msg.userRole ?? undefined} isBot={msg.isBot} userStatus={getUserStatus?.(msg.userId)} currentUserId={currentUserId} onSendDM={onSendDM ?? noop} onMention={onMention ?? noop}>
                  <span className={`text-[15px] font-bold hover:underline ${getRoleColorClass(msg.userRole)}`}>{getMessageDisplayName(msg.userName)}</span>
                </ClickableUser>
                {msg.isBot && (
                  <span className="rounded bg-blue-500/20 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 dark:text-blue-400">BOT</span>
                )}
                {shouldShowRoleBadge(msg.userRole) && (
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${getRoleBadgeClass(msg.userRole)}`}>{ROLE_LABELS[msg.userRole as ClassRole]}</span>
                )}
                <span className="text-[11px] text-muted-foreground cursor-default shrink-0" title={formatFullDateTime(msg.createdAt)}>{formatRelativeTime(msg.createdAt)}</span>
                {isEdited && !isOptimistic && <span className="text-[10px] text-subtle-foreground shrink-0">(수정됨)</span>}
              </div>
            )}

            {isEditing ? (
              <div className="mt-1">
                <textarea ref={editRef} value={editContent} onChange={(e) => setEditContent(e.target.value)} onKeyDown={handleEditKeyDown}
                  className="w-full resize-none rounded bg-hover px-2 py-1 text-sm text-foreground-strong focus:outline-none focus:ring-1 focus:ring-orange-500"
                  rows={getEditTextareaRows(editContent)}
                  aria-label="메시지 수정" />
                {/* 데스크톱: 키보드 힌트 유지 */}
                <div className="mt-1 hidden md:flex items-center gap-2 text-[11px] text-subtle-foreground">
                  <span>Enter 저장</span><span>·</span><span>Escape 취소</span>
                </div>
                {/* 모바일: 탭 가능한 저장/취소 — 소프트 키보드엔 Escape 없음·Enter 모호 */}
                <div className="mt-1.5 flex md:hidden items-center justify-end gap-2">
                  <button type="button" onClick={() => { setEditContent(msg.content); setIsEditing(false); }}
                    className="rounded-md px-3 py-1.5 text-xs text-hover-foreground active:bg-control">취소</button>
                  <button type="button" onClick={handleEditSubmit}
                    className="rounded-md bg-orange-600 px-3 py-1.5 text-xs font-medium text-white active:bg-orange-500">저장</button>
                </div>
              </div>
            ) : (
              <>
                <div className="inline">
                  <MarkdownContent
                    content={msg.content}
                    onUserMentionClick={onUserMentionClick}
                    onGroupMentionClick={onGroupMentionClick}
                    onChannelMentionClick={onChannelMentionClick}
                  />
                  {!isGroupStart && isEdited && !isOptimistic && (
                    <span className="ml-1 text-[10px] text-subtle-foreground">(수정됨)</span>
                  )}
                </div>
                {firstUrl && <LinkPreview url={firstUrl} />}
              </>
            )}

            {msg.attachments && msg.attachments.length > 0 && (
              <div className="space-y-1">{msg.attachments.map((att) => <FileAttachment key={att.id} attachment={att} />)}</div>
            )}

            {msg.poll && <PollCard poll={msg.poll} currentUserId={currentUserId ?? null} />}
            {!isOptimistic && !isFailed && <ReactionBar messageId={msg.id} initialReactions={msg.reactions} currentUserName={currentUserName} />}

            {isFailed && (
              <div className="mt-1 flex items-center gap-2 text-xs">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-red-600 dark:text-red-400">
                  <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                <span className="text-red-600 dark:text-red-400">전송 실패</span>
                <button onClick={() => onRetry?.(msg.id)} className="text-orange-700 dark:text-orange-400 hover:text-orange-800 dark:hover:text-orange-300 hover:underline">재시도</button>
                <span className="text-subtle-foreground dark:text-zinc-700">·</span>
                <button onClick={() => onDismissFailed?.(msg.id)} className="text-subtle-foreground hover:text-hover-foreground hover:underline">삭제</button>
              </div>
            )}

            {(msg.replyCount ?? 0) > 0 && (
              <button onClick={() => onOpenThread?.(msg)} className="mt-1 flex items-center gap-2 rounded-md border border-transparent px-1.5 py-1 hover:border-control hover:bg-surface-raised">
                <div className="flex -space-x-1.5">
                  {(msg.threadParticipants ?? []).map((p) => (
                    <Avatar key={p.id} userId={p.id} name={p.name} avatarUrl={p.avatarUrl} size="xs" />
                  ))}
                </div>
                <span className="text-xs font-medium text-orange-600 dark:text-orange-400 hover:underline">{formatReplyCountLabel(msg.replyCount ?? 0)}</span>
                {msg.threadLastReplyAt && (
                  <span className="text-[11px] text-subtle-foreground">마지막 답글 {formatThreadLastReply(msg.threadLastReplyAt)}</span>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
});

function MessageSkeleton() {
  return (
    <div className="flex gap-3 px-2 py-3">
      <div className="h-10 w-10 animate-pulse rounded-full bg-hover" />
      <div className="flex-1 space-y-2">
        <div className="flex gap-2">
          <div className="h-3 w-24 animate-pulse rounded bg-hover" />
          <div className="h-3 w-12 animate-pulse rounded bg-hover" />
        </div>
        <div className="h-3 w-3/4 animate-pulse rounded bg-hover" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-hover" />
      </div>
    </div>
  );
}

export function MessageList({ messages, isLoading, fetchError = false, onRetryLoad, currentUserId, currentUserName, currentUserRole, channelId, classId, onEdit, onDelete, onOpenThread, onSendDM, onMention, onUserMentionClick, onGroupMentionClick, onChannelMentionClick, getUserStatus, onLoadMore, hasMore, onReply, onJumpToMessage, targetMessageId, scrollNonce = 0, bottomInsetPx = 0, onRetry, onDismissFailed, canPin = false }: MessageListProps) {
  // 본인이 속한 그룹 slug — @@그룹 멘션 강조 판정용. useMentionData는 클래스별 프리로드 캐시(ChatInput과 공유 → 추가 fetch 없음).
  const { groups: mentionGroups } = useMentionData(classId ?? null);
  const myGroupSlugs = useMemo(
    () => mentionGroups.filter((g) => g.viewerIsMember).map((g) => g.slug),
    [mentionGroups],
  );
  // 신규 id 임베드 그룹 멘션 강조 판정용 — 본문의 group:id가 viewer 그룹 id와 겹치는지.
  const myGroupIds = useMemo(
    () => mentionGroups.filter((g) => g.viewerIsMember).map((g) => g.id),
    [mentionGroups],
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [newMsgCount, setNewMsgCount] = useState(0);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const isNearBottomRef = useRef(true);
  const { toast } = useToast();
  // "NEW" 라인 — 채널 진입 시 마지막으로 본 메시지 ID 저장
  const seenBoundaryRef = useRef<string | null>(null);
  const [newLineAfterMsgId, setNewLineAfterMsgId] = useState<string | null>(null);
  const prevChannelRef = useRef(channelId);
  const prevScrollHeightRef = useRef(0);
  const isLoadingMoreRef = useRef(false);
  const [editRequestId, setEditRequestId] = useState<string | null>(null);
  // 안정적 콜백 — 인라인 화살표면 매 렌더·매 행마다 새 참조라 memo(MessageItem)가 무력화됨.
  const handleEditRequestHandled = useCallback(() => setEditRequestId(null), []);
  // 첫 진입 스크롤 안정화 — 끝나기 전엔 컨테이너를 visibility:hidden 유지하여
  // lazy load(이미지·링크프리뷰)로 인한 height 변화를 사용자가 보지 않게 함
  const [isInitialScrollDone, setIsInitialScrollDone] = useState(true);
  const isInitialScrollDoneRef = useRef(true);
  // 점프(특정 메시지로 스크롤) 진행 중 — 하단 스크롤 effect가 양보하도록 신호. 도착 시 해제.
  const pendingJumpRef = useRef(false);

  // ↑키로 마지막 내 메시지 수정 요청 수신
  useEffect(() => {
    function handleEditLast() {
      const lastOwn = findLastOwnEditableMessage(messages, currentUserId);
      if (lastOwn) {
        setEditRequestId(lastOwn.id);
        // 해당 메시지로 스크롤
        requestAnimationFrame(() => {
          document.getElementById(`msg-${lastOwn.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        });
      }
    }
    window.addEventListener('edit-last-message', handleEditLast);
    return () => window.removeEventListener('edit-last-message', handleEditLast);
  }, [messages, currentUserId]);

  // 메시지를 오래된 순서(위→아래)로
  const sorted = useMemo(() => [...messages].reverse(), [messages]);

  // 채널 변경 시 하단 스크롤 + 카운터 리셋 + NEW 라인 경계 설정
  useEffect(() => {
    if (channelId !== prevChannelRef.current) {
      prevChannelRef.current = channelId;
      setNewMsgCount(0);
      seenBoundaryRef.current = null; // 새 채널 로드 시 초기화
      setNewLineAfterMsgId(null);
      // 새 채널 로드 — 안정화 끝날 때까지 hidden
      setIsInitialScrollDone(false);
      isInitialScrollDoneRef.current = false;
      // 이전 채널의 미완료 점프 pending이 새 채널로 새지 않게 리셋(하단 스크롤 누수 방지).
      pendingJumpRef.current = false;
    }
  }, [channelId]);

  // 점프 요청이 들어오면 즉시 pending 표시 — 같은 커밋에서 하단스크롤 effect가 이를 보고 양보.
  // (반드시 아래 "하단 스크롤" effect보다 먼저 선언 — React는 effect를 선언 순서대로 실행.)
  useEffect(() => {
    if (targetMessageId) pendingJumpRef.current = true;
  }, [targetMessageId, scrollNonce]);

  // 초기 로드 완료 시 하단 스크롤
  useEffect(() => {
    if (!isLoading && sorted.length > 0 && scrollRef.current) {
      // 점프 진행 중이면 하단 강제 스크롤 양보 — 점프 effect가 위치를 잡는다.
      // 단 리스트 가시성 게이트는 풀어(숨김 방지) 점프가 화면에 보이게 한다.
      if (pendingJumpRef.current) {
        if (!isInitialScrollDoneRef.current) {
          isInitialScrollDoneRef.current = true;
          setIsInitialScrollDone(true);
        }
        return;
      }
      const el = scrollRef.current;
      // loadMore 후 스크롤 위치 복원
      if (isLoadingMoreRef.current) {
        const newScrollHeight = el.scrollHeight;
        const addedHeight = newScrollHeight - prevScrollHeightRef.current;
        el.scrollTop = addedHeight;
        isLoadingMoreRef.current = false;
        return;
      }
      // 첫 진입 — 여러 프레임에 걸쳐 강제 최하단 (lazy load layout shift 흡수)
      if (!isInitialScrollDoneRef.current) {
        const scrollToBottomInstant = () => {
          if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        };
        scrollToBottomInstant();
        requestAnimationFrame(() => {
          scrollToBottomInstant();
          requestAnimationFrame(() => {
            scrollToBottomInstant();
            isInitialScrollDoneRef.current = true;
            setIsInitialScrollDone(true);
          });
        });
        return;
      }
      // 초기 외 (메시지 카운트 변경 등) — 즉시
      bottomRef.current?.scrollIntoView();
    }
    // channelId 필수: 채널 변경 effect가 channelId 기준으로 isInitialScrollDone=false(숨김)로
    // 만드는데, 이 복구 effect가 sorted.length에만 반응하면 두 채널의 메시지 수가 같고 둘 다
    // 캐시돼 isLoading이 안 바뀔 때 복구가 영영 안 걸려 화면이 숨김으로 박힌다.
  }, [isLoading, sorted.length, channelId]);

  // 초기 로드 완료 후 "seen boundary" 설정 — 이후 메시지가 NEW 라인 아래로
  useEffect(() => {
    if (!isLoading && sorted.length > 0 && !seenBoundaryRef.current) {
      const boundary = pickInitialSeenBoundaryId(sorted);
      if (boundary) seenBoundaryRef.current = boundary;
    }
  }, [isLoading, sorted]);

  // 새 메시지 추가 시 하단에 있으면 자동 스크롤, 아니면 카운터 증가 + NEW 라인
  const prevMsgCountRef = useRef(sorted.length);
  const scrolledForTargetRef = useRef<string | null>(null);
  useEffect(() => {
    const added = sorted.length - prevMsgCountRef.current;
    // 점프(컨텍스트 윈도우 스왑) 중엔 length 증가가 새 메시지가 아니므로 자동 하단 스크롤/언리드 카운트 금지.
    // (안 그러면 하단 근처에서 점프 시 이 effect의 bottomRef.scrollIntoView가 점프의 센터 스크롤을 덮어써
    //  타겟에 도달 못 하고 바닥에 고착된다 — pendingJumpRef는 onArrive에서 해제.)
    if (isNewMessageAppend(added, pendingJumpRef.current)) {
      if (isNearBottomRef.current) {
        requestAnimationFrame(() => {
          bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
        });
        setNewMsgCount(0);
        // 초기 진입 자동 스크롤 시엔 NEW 라인 유지 — 사용자가 채널 진입 시
        // unread 경계를 볼 수 있어야 함. 채널 전환 시에는 채널 변경 effect에서 이미 초기화.
        // NEW 라인은 초기 로드 이후 실제 새 메시지가 도착했을 때만 제거.
        if (isInitialScrollDoneRef.current) {
          setNewLineAfterMsgId(null);
          seenBoundaryRef.current = sorted[sorted.length - 1]?.id ?? null;
        }
      } else {
        setNewMsgCount((c) => c + added);
        // 스크롤 올린 상태에서 새 메시지 → NEW 라인 표시
        if (!newLineAfterMsgId && seenBoundaryRef.current) {
          setNewLineAfterMsgId(seenBoundaryRef.current);
        }
      }
    }
    prevMsgCountRef.current = sorted.length;
  }, [sorted.length, newLineAfterMsgId]);

  // "내가" 마지막 메시지에 스레드 답글을 달면, 하단 근처일 때 하단으로 스크롤해 "N개의 답글"
  // 인디케이터를 보이게 한다(답글 달림 확인). sorted.length는 안 변해 위 새-메시지 effect가
  // 못 잡으므로 별도 처리. ThreadPanel이 "본인 답글 시에만" dispatch하는 'thread-reply-added'로
  // 게이트 — 타인 답글로는 스크롤 안 함(읽던 중 끌려가는 jank 방지). 실제 스크롤은 replyCount
  // 증가 effect에서 실행(인디케이터 렌더 후라 타이밍 정확).
  const lastMsg = sorted[sorted.length - 1];
  const sortedRef = useRef(sorted);
  sortedRef.current = sorted;
  const ownThreadReplyRef = useRef(false);
  const lastReplyTrackRef = useRef<{ id: string | undefined; count: number }>({ id: lastMsg?.id, count: lastMsg?.replyCount ?? 0 });

  useEffect(() => {
    function onOwnThreadReply(e: Event) {
      const parentId = (e as CustomEvent<{ parentMessageId?: string }>).detail?.parentMessageId;
      const lastId = sortedRef.current[sortedRef.current.length - 1]?.id;
      if (parentId && parentId === lastId) ownThreadReplyRef.current = true;
    }
    window.addEventListener('thread-reply-added', onOwnThreadReply);
    return () => window.removeEventListener('thread-reply-added', onOwnThreadReply);
  }, []);

  useEffect(() => {
    const id = lastMsg?.id;
    const count = lastMsg?.replyCount ?? 0;
    const prev = lastReplyTrackRef.current;
    // 내가 단 답글로 마지막 메시지 답글 수가 늘었고(인디케이터 높이 증가) 하단 근처면 재스크롤.
    if (id && id === prev.id && count > prev.count && ownThreadReplyRef.current && isNearBottomRef.current) {
      requestAnimationFrame(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      });
    }
    if (count > prev.count) ownThreadReplyRef.current = false; // 플래그 소비
    lastReplyTrackRef.current = { id, count };
  }, [lastMsg?.id, lastMsg?.replyCount]);

  // targetMessageId로 스크롤 이동 + 하이라이트
  useEffect(() => {
    if (!targetMessageId || isLoading) return;
    // 이미 이 targetMessageId로 점프해 "도착"까지 끝났으면(pending 해제) 재실행 방지.
    // 단 아직 도착 전(pending)이면 조기 return 하지 않는다 — settle watcher는 이 effect의 cleanup으로
    // 취소되는데, settle 중 sorted가 바뀌어(동시 도착 메시지 등) 재실행되면 watcher가 취소된 채
    // dedupe로 막혀 재무장이 영영 안 돼 pending이 고착(자동스크롤·언리드 영구 정지)된다. pending 동안엔
    // fall through 해 watcher를 재무장(+타겟 재센터)하고, onArrive에서 pending이 풀리면 그때부터 dedupe가 막는다.
    const scrollKey = scrollDedupeKey(targetMessageId, scrollNonce);
    if (scrolledForTargetRef.current === scrollKey && !pendingJumpRef.current) return;
    const exists = sorted.some((m) => m.id === targetMessageId);
    if (!exists) {
      // 로드 완료(isLoading=false) 후에도 데이터에 대상이 없으면 — 삭제/불러오기 실패로 점프 불가.
      // 점프를 포기하고 pending 해제(안 그러면 하단 스크롤이 영원히 양보돼 누수). 사용자에게 알림.
      pendingJumpRef.current = false;
      toast('메시지를 불러올 수 없습니다', 'error');
      return;
    }

    const el = document.getElementById(`msg-${targetMessageId}`);
    const container = scrollRef.current;
    if (!el || !container) return; // 아직 DOM에 없음 — dedupe 찍지 않고 다음 렌더(요소 등장)에서 재시도

    scrolledForTargetRef.current = scrollKey;
    let highlightTimer: ReturnType<typeof setTimeout> | null = null;
    let restartRaf = 0;
    const cancelScroll = scrollToCenterAndWait(el, container, () => {
      // 스크롤 정착 후 — 그때 하이라이트를 켠다(출발이 아니라 도착 시점).
      pendingJumpRef.current = false;
      // 같은 메시지로 재점프 시에도 애니메이션이 재시작되도록 한 프레임 off 후 on.
      setHighlightId(null);
      restartRaf = requestAnimationFrame(() => {
        setHighlightId(targetMessageId);
        highlightTimer = setTimeout(() => setHighlightId(null), MESSAGE_HIGHLIGHT_DURATION_MS);
      });
    });
    return () => {
      cancelScroll();
      cancelAnimationFrame(restartRaf);
      if (highlightTimer !== null) clearTimeout(highlightTimer);
    };
  }, [targetMessageId, scrollNonce, isLoading, sorted, toast]);

  // 링크 프리뷰 / 첨부 이미지 로드 완료 시 — 하단 근처면 스크롤 재맞춤.
  // (이미지는 lazy load라 DOM 진입 시점엔 height 0 → 첫 scrollIntoView가 텍스트까지만 내려감)
  useEffect(() => {
    function handleLazyLoaded() {
      // 점프 진행 중엔 하단 재정렬 양보 — 점프 윈도우의 이미지 lazy-load가 센터 스크롤을 바닥으로 끌지 않게.
      if (pendingJumpRef.current) return;
      if (!isNearBottomRef.current) return;
      // 첫 진입 안정화 중엔 instant — 사용자에게 보이는 smooth-scroll-down jank 방지
      const behavior: ScrollBehavior = isInitialScrollDoneRef.current ? 'smooth' : 'auto';
      requestAnimationFrame(() => {
        bottomRef.current?.scrollIntoView({ behavior });
      });
    }
    window.addEventListener('link-preview-loaded', handleLazyLoaded);
    window.addEventListener('chat-attachment-loaded', handleLazyLoaded);
    return () => {
      window.removeEventListener('link-preview-loaded', handleLazyLoaded);
      window.removeEventListener('chat-attachment-loaded', handleLazyLoaded);
    };
  }, []);

  const handleScroll = useCallback(() => {
    if (!scrollRef.current) return;
    const el = scrollRef.current;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    isNearBottomRef.current = isNearBottom(distFromBottom);
    setShowScrollBtn(shouldShowScrollButton(distFromBottom));

    // 상단 도달 시 이전 메시지 로드
    if (shouldTriggerLoadMore(el.scrollTop) && hasMore && onLoadMore && !isLoadingMoreRef.current) {
      isLoadingMoreRef.current = true;
      prevScrollHeightRef.current = el.scrollHeight;
      onLoadMore();
    }
  }, [hasMore, onLoadMore]);

  function scrollToBottom() {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    setShowScrollBtn(false);
    setNewMsgCount(0);
  }

  const firstUnreadId = (() => {
    if (!newLineAfterMsgId) return null;
    const idx = sorted.findIndex((_, i) => sorted[i - 1]?.id === newLineAfterMsgId);
    return idx >= 0 ? (sorted[idx]?.id ?? null) : null;
  })();

  if (isLoading && messages.length === 0) {
    return (
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {Array.from({ length: INITIAL_SKELETON_COUNT }).map((_, i) => <MessageSkeleton key={i} />)}
      </div>
    );
  }

  // 초기 로드 실패 — 빈 채널과 구분된 에러 UI
  if (fetchError && messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-subtle-foreground animate-fade-in">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-red-100 dark:bg-red-900/20">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-red-500">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
        </div>
        <p className="text-sm font-medium text-muted-foreground">메시지를 불러오지 못했습니다</p>
        <button
          type="button"
          onClick={onRetryLoad}
          className="rounded-lg bg-control px-4 py-1.5 text-sm text-foreground-bright hover:bg-control-strong"
        >
          다시 시도
        </button>
      </div>
    );
  }

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center text-subtle-foreground animate-fade-in">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-hover/50 border border-control/30">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-faint-foreground">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        </div>
        <p className="text-sm font-medium text-muted-foreground">아직 메시지가 없습니다</p>
        <p className="mt-1 text-xs text-faint-foreground">첫 메시지를 보내 대화를 시작해보세요</p>
      </div>
    );
  }

  return (
    <div className="relative flex-1 overflow-hidden">
      <div
        ref={scrollRef}
        className="absolute inset-0 overflow-y-auto px-2 py-2"
        style={{ visibility: isInitialScrollDone ? 'visible' : 'hidden' }}
        onScroll={handleScroll}
        role="log"
        aria-live="polite"
        aria-label="메시지 목록"
      >
        {sorted.map((msg, i) => {
          const prevMsg = sorted[i - 1];
          const isGroupStart = !isSameGroup(prevMsg, msg);
          const showDateSep = needsDateSeparator(prevMsg, msg);
          const showNewLine = shouldShowNewLine(prevMsg?.id, newLineAfterMsgId);

          return (
            <div key={msg.id}>
              {showNewLine && (
                <div className="my-2 flex items-center gap-2">
                  <div className="flex-1 border-t border-orange-500/60" />
                  <span className="text-[10px] font-bold text-orange-600 dark:text-orange-400">NEW</span>
                  <div className="flex-1 border-t border-orange-500/60" />
                </div>
              )}
            <MessageItem
              msg={msg}
              isGroupStart={isGroupStart}
              showDateSep={showDateSep}
              currentUserId={currentUserId}
              currentUserName={currentUserName}
              currentUserRole={currentUserRole}
              onEdit={onEdit}
              onDelete={onDelete}
              onOpenThread={onOpenThread}
              onSendDM={onSendDM}
              onMention={onMention}
              onUserMentionClick={onUserMentionClick}
              onGroupMentionClick={onGroupMentionClick}
              onChannelMentionClick={onChannelMentionClick}
              getUserStatus={getUserStatus}
              onReply={onReply}
              onJumpToMessage={onJumpToMessage}
              isHighlighted={msg.id === highlightId}
              onRetry={onRetry}
              onDismissFailed={onDismissFailed}
              editRequested={editRequestId === msg.id}
              onEditRequestHandled={handleEditRequestHandled}
              canPin={canPin}
              classId={classId}
              myGroupSlugs={myGroupSlugs}
              myGroupIds={myGroupIds}
            />
            </div>
          );
        })}
        {/* 플로팅 음성 컨트롤바가 가리지 않도록 끝에 여백 — 스크롤 시 마지막 메시지가 바 위로 올라옴 */}
        {bottomInsetPx > 0 && <div aria-hidden style={{ height: bottomInsetPx }} />}
        {/* 입력창 위에 absolute로 뜨는 타이핑 인디케이터(h-6)가 마지막 메시지를 가리지 않도록
            상시 최소 여백 확보(타이핑 토글과 무관한 고정 높이라 스크롤 밀림 없음). */}
        <div aria-hidden className="h-6 shrink-0" />
        <div ref={bottomRef} />
      </div>

      {firstUnreadId && (
        <button
          onClick={() => document.getElementById(`msg-${firstUnreadId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}
          className="absolute top-2 left-1/2 z-20 -translate-x-1/2 flex items-center gap-1 rounded-full bg-orange-500/90 px-3 py-1 text-[11px] font-medium text-white shadow hover:bg-orange-500 transition-colors"
        >
          읽지 않은 메시지로 이동 ↑
        </button>
      )}

      {showScrollBtn && (
        <button onClick={scrollToBottom} className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full bg-orange-600 px-4 py-1.5 text-xs font-medium text-white shadow-lg hover:bg-orange-500 transition-colors">
          {newMsgCount > 0 ? `${newMsgCount}개의 새 메시지 ↓` : '최하단으로 이동 ↓'}
        </button>
      )}
    </div>
  );
}
