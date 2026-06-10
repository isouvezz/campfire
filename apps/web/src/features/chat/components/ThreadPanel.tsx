'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Trash2, MessageSquare, Copy, Link2, Pin, Flag, SmilePlus, ChevronLeft, AtSign } from 'lucide-react';
import { ChatHeaderActionsMenu } from './ChatHeaderActionsMenu';
import { MarkdownContent } from './MarkdownContent';
import { FileAttachment } from './FileAttachment';
import { ReactionBar } from './ReactionBar';
import { EmojiPickerButton } from './EmojiPicker';
import { ChatInput, type ChatInputHandle } from './ChatInput';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useFileDropZone } from '../hooks/useFileDropZone';
import { Avatar } from '@/components/ui/Avatar';
import { ClickableUser } from '@/components/ui/UserProfilePopup';
import { getRoleColorClass, getMessageDisplayName, formatRelativeTime, getEditTextareaRows, buildMessageLink, MOBILE_LONG_PRESS_DURATION_MS } from './_lib';
import type { MessageDto } from '@campfire/shared';
import { RightSidebarShell } from './RightSidebarShell';
import { useToast } from '@/components/ui/Toast';
import { ReportModal } from './ReportModal';
import { hapticLight, pushBackHandler } from '@/lib/mobile-bridge';

interface ThreadPanelProps {
  parentMessage?: MessageDto;
  /** parentMessage가 없을 때 사용. thread GET 응답의 parent를 헤더 소스로 사용함. */
  parentMessageId?: string;
  /** 지정된 답글을 열자마자 스크롤+하이라이트 */
  highlightReplyId?: string;
  currentUserId?: string;
  classId?: string | null;
  /** 핀 권한 — 스레드 답글에서도 핀/해제 허용 여부 */
  canPin?: boolean;
  channelName?: string | null;
  channelType?: string;
  onClose: () => void;
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  onGroupMentionClick?: (token: string, e: React.MouseEvent) => void;
  onChannelMentionClick?: (channelId: string) => void;
  getUserStatus?: (userId: string) => string;
  onSendDM?: (userId: string) => void;
  onMention?: (userName: string) => void;
  widthClassName?: string;
  /** true이면 RightSidebarShell 헤더를 렌더하지 않음 (ActivityHub 내 pane 본문용) */
  hideHeader?: boolean;
  // ── 모바일 풀스크린 헤더(채널 헤더식: 뒤로·제목·내활동·케밥)용 — 채널의 핸들러를 ChatPanel에서 주입 ──
  channelId?: string | null;
  /** 내 활동(ActivityHub) 열기 + 안읽음 카운트 — 채널 헤더의 AtSign 버튼과 동일. */
  onOpenActivity?: () => void;
  activityUnread?: number;
  /** 케밥(검색·고정·멤버) — 채널 헤더와 동일. */
  onSearch?: () => void;
  onTogglePin?: () => void;
  onToggleMembers?: () => void;
  pinActive?: boolean;
  membersActive?: boolean;
}

const noop = () => {};

const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '😮', '😢'] as const;

function ThreadMessageRow({
  msg, isGroupStart, currentUserId, classId, canPin, onUserMentionClick, onGroupMentionClick, onChannelMentionClick, getUserStatus, onSendDM, onMention, onEdit, onDelete,
}: {
  msg: MessageDto;
  isGroupStart: boolean;
  currentUserId?: string;
  classId?: string | null;
  canPin?: boolean;
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  onGroupMentionClick?: (token: string, e: React.MouseEvent) => void;
  onChannelMentionClick?: (channelId: string) => void;
  getUserStatus?: (userId: string) => string;
  onSendDM?: (userId: string) => void;
  onMention?: (userName: string) => void;
  onEdit?: (id: string, content: string) => void;
  onDelete?: (id: string) => void;
}) {
  const isOwn = msg.userId === currentUserId;
  const isEdited = msg.createdAt !== msg.updatedAt;
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState(msg.content);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [isPinning, setIsPinning] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { toast } = useToast();

  // 네이티브 Android 백버튼 — 액션시트가 열려 있으면 닫는다.
  useEffect(() => {
    if (!showMobileMenu) return;
    return pushBackHandler(() => { setShowMobileMenu(false); return true; });
  }, [showMobileMenu]);

  function handleTouchStart() {
    longPressRef.current = setTimeout(() => { hapticLight(); setShowMobileMenu(true); }, MOBILE_LONG_PRESS_DURATION_MS);
  }

  function handleTouchEnd() {
    if (longPressRef.current) { clearTimeout(longPressRef.current); longPressRef.current = null; }
  }

  return (
    <div
      className="group/reply relative flex gap-3 px-1 py-1"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchMove={handleTouchEnd}
    >
      <div className="w-7 flex-shrink-0">
        {isGroupStart ? (
          <ClickableUser userId={msg.userId} userName={getMessageDisplayName(msg.userName)} userAvatarUrl={msg.userAvatarUrl} userRole={msg.userRole ?? undefined} isBot={msg.isBot} userStatus={getUserStatus?.(msg.userId)} classId={classId ?? undefined} currentUserId={currentUserId ?? ''} onSendDM={onSendDM ?? noop} onMention={onMention ?? noop}>
            <Avatar userId={msg.userId} name={getMessageDisplayName(msg.userName)} avatarUrl={msg.userAvatarUrl} size="sm" />
          </ClickableUser>
        ) : null}
      </div>
      <div className="min-w-0 flex-1">
        {isGroupStart && (
          <div className="flex items-baseline gap-2">
            <ClickableUser userId={msg.userId} userName={getMessageDisplayName(msg.userName)} userAvatarUrl={msg.userAvatarUrl} userRole={msg.userRole ?? undefined} isBot={msg.isBot} userStatus={getUserStatus?.(msg.userId)} classId={classId ?? undefined} currentUserId={currentUserId ?? ''} onSendDM={onSendDM ?? noop} onMention={onMention ?? noop}>
              <span className={`text-sm font-bold hover:underline ${getRoleColorClass(msg.userRole)}`}>{getMessageDisplayName(msg.userName)}</span>
            </ClickableUser>
            <span className="text-[10px] text-faint-foreground">{formatRelativeTime(msg.createdAt)}</span>
            {isEdited && <span className="text-[10px] text-faint-foreground">(수정됨)</span>}
          </div>
        )}

        {isEditing ? (
          <div className="mt-1">
            <textarea
              autoFocus
              value={editContent}
              onChange={(e) => setEditContent(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); onEdit?.(msg.id, editContent.trim()); setIsEditing(false); }
                if (e.key === 'Escape') { setEditContent(msg.content); setIsEditing(false); }
              }}
              rows={getEditTextareaRows(editContent)}
              className="w-full resize-none rounded bg-hover px-2 py-1 text-sm text-foreground-strong focus:outline-none focus:ring-1 focus:ring-orange-500"
            />
            {/* 데스크톱: 키보드 힌트 */}
            <div className="mt-1 hidden md:flex items-center gap-2 text-[11px] text-subtle-foreground">
              <span>Enter 저장</span><span>·</span><span>Shift+Enter 줄바꿈</span><span>·</span><span>Escape 취소</span>
            </div>
            {/* 모바일: 탭 가능한 저장/취소 */}
            <div className="mt-1.5 flex md:hidden items-center justify-end gap-2">
              <button type="button" onClick={() => { setEditContent(msg.content); setIsEditing(false); }}
                className="rounded-md px-3 py-1.5 text-xs text-hover-foreground active:bg-control">취소</button>
              <button type="button" onClick={() => { onEdit?.(msg.id, editContent.trim()); setIsEditing(false); }}
                className="rounded-md bg-orange-600 px-3 py-1.5 text-xs font-medium text-white active:bg-orange-500">저장</button>
            </div>
          </div>
        ) : (
          <>
            <MarkdownContent content={msg.content} onUserMentionClick={onUserMentionClick} onGroupMentionClick={onGroupMentionClick} onChannelMentionClick={onChannelMentionClick} />
            {msg.attachments && msg.attachments.length > 0 && (
              <div className="space-y-1">{msg.attachments.map((att) => <FileAttachment key={att.id} attachment={att} />)}</div>
            )}
            <ReactionBar messageId={msg.id} initialReactions={msg.reactions} />
          </>
        )}
      </div>

      {/* 데스크톱: hover 툴바 — 변경 없음 */}
      {!isEditing && (
        <div className="absolute -top-3 right-1 hidden items-center gap-0.5 rounded-lg border border-control/80 bg-popover p-1 shadow-xl group-hover/reply:flex group-focus-within/reply:flex">
          <EmojiPickerButton onSelect={(emoji) => {
            window.dispatchEvent(new CustomEvent('reaction-toggle-request', { detail: { messageId: msg.id, emoji } }));
          }} />
          {isOwn && (
            <>
              <button onClick={() => { setEditContent(msg.content); setIsEditing(true); }} className="rounded-md p-1.5 text-muted-foreground hover:bg-control hover:text-foreground-strong" title="수정" aria-label="수정"><Pencil size={14} /></button>
              <button onClick={() => onDelete?.(msg.id)} className="rounded-md p-1.5 text-muted-foreground hover:bg-red-600/10 dark:hover:bg-red-900/50 hover:text-red-600 dark:hover:text-red-400" title="삭제" aria-label="삭제"><Trash2 size={14} /></button>
            </>
          )}
        </div>
      )}

      {/* 모바일: 롱프레스 바텀 시트 */}
      {showMobileMenu && (
        <>
          <div className="fixed inset-0 z-40 bg-black/50" onClick={() => setShowMobileMenu(false)} />
          <div className="fixed inset-x-0 bottom-0 z-50 rounded-t-2xl bg-surface-panel shadow-2xl pb-[env(safe-area-inset-bottom)] animate-slide-up-sheet">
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
              {isOwn && (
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
              {!isOwn && classId && (
                <button
                  onClick={() => { setShowReport(true); setShowMobileMenu(false); }}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm text-foreground-bright active:bg-control/50"
                >
                  <Flag size={18} /> 신고
                </button>
              )}
              {isOwn && onDelete && (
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

      {confirmingDelete && (
        <ConfirmDialog
          message="이 답글을 삭제할까요?"
          confirmLabel="삭제"
          cancelLabel="취소"
          onConfirm={() => { hapticLight(); onDelete?.(msg.id); setConfirmingDelete(false); }}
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
    </div>
  );
}

export function ThreadPanel({
  parentMessage, parentMessageId, highlightReplyId, currentUserId, classId, canPin = false, channelName, channelType,
  onClose, onUserMentionClick, onGroupMentionClick, onChannelMentionClick, getUserStatus, onSendDM, onMention,
  channelId, onOpenActivity, activityUnread = 0, onSearch, onTogglePin, onToggleMembers, pinActive = false, membersActive = false,
  widthClassName = 'md:w-[420px]',
  hideHeader = false,
}: ThreadPanelProps) {
  const { toast } = useToast();
  const [replies, setReplies] = useState<MessageDto[]>([]);
  const [fetchedParent, setFetchedParent] = useState<MessageDto | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const cancelledRef = useRef(false);
  const fetchingRef = useRef(false);
  const threadInputRef = useRef<ChatInputHandle>(null);

  // 스레드 패널 전체를 파일 드롭존으로 — 답글 입력창 단독이 아니라 패널 어디에 놓아도 첨부.
  const drop = useFileDropZone({
    enabled: true,
    onFiles: (files) => threadInputRef.current?.addFiles(files),
  });

  // 유효한 부모 id — parentMessage 또는 parentMessageId 중 하나는 반드시 존재해야 함
  const parentId = parentMessage?.id ?? parentMessageId ?? '';

  // 헤더에 표시할 부모 메시지 — prop으로 받거나 fetch 응답에서 채움
  const headerParent = parentMessage ?? fetchedParent;

  const fetchReplies = useCallback(async () => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      setIsLoading(true);
      const res = await fetch(`/api/v1/messages/${parentId}/thread?limit=50`);
      if (cancelledRef.current) return;
      if (res.ok) {
        const json = await res.json() as { parent?: MessageDto; data: MessageDto[]; meta?: { pagination?: { nextCursor: string | null; hasMore: boolean } } };
        if (!cancelledRef.current) {
          if (json.parent && !parentMessage) setFetchedParent(json.parent);
          setReplies(json.data);
          setNextCursor(json.meta?.pagination?.nextCursor ?? null);
          setHasMore(json.meta?.pagination?.hasMore ?? false);
        }
      }
    } catch { /* network */ } finally {
      fetchingRef.current = false;
      if (!cancelledRef.current) setIsLoading(false);
    }
  }, [parentId, parentMessage]);

  const loadMore = useCallback(async () => {
    if (!hasMore || !nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const res = await fetch(`/api/v1/messages/${parentId}/thread?limit=50&cursor=${nextCursor}`);
      if (res.ok) {
        const json = await res.json() as { data: MessageDto[]; meta?: { pagination?: { nextCursor: string | null; hasMore: boolean } } };
        setReplies((prev) => [...json.data, ...prev]);
        setNextCursor(json.meta?.pagination?.nextCursor ?? null);
        setHasMore(json.meta?.pagination?.hasMore ?? false);
      }
    } catch { /* network */ } finally {
      setIsLoadingMore(false);
    }
  }, [hasMore, nextCursor, isLoadingMore, parentId]);

  useEffect(() => {
    cancelledRef.current = false;
    fetchReplies();
    return () => { cancelledRef.current = true; };
  }, [fetchReplies]);

  useEffect(() => {
    function handleThreadReplied(e: Event) {
      const detail = (e as CustomEvent).detail as { parentMessageId: string };
      if (detail.parentMessageId === parentId) fetchReplies();
    }
    window.addEventListener('thread-replied', handleThreadReplied);
    return () => window.removeEventListener('thread-replied', handleThreadReplied);
  }, [parentId, fetchReplies]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [replies.length]);

  // highlightReplyId: 답글 로드 완료 후 해당 답글로 스크롤 + 하이라이트
  useEffect(() => {
    if (!highlightReplyId || isLoading || replies.length === 0) return;
    const exists = replies.some((r) => r.id === highlightReplyId);
    if (!exists) return;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    requestAnimationFrame(() => {
      const el = document.getElementById(`thread-reply-${highlightReplyId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightId(highlightReplyId);
        timerId = setTimeout(() => setHighlightId(null), 1500);
      }
    });
    return () => { if (timerId !== null) clearTimeout(timerId); };
  }, [highlightReplyId, isLoading, replies]);

  const postThreadReply = useCallback(async (content: string, attachments?: { fileName: string; fileSize: number; mimeType: string; url: string }[], mentionedUserIds?: string[]) => {
    const effectiveChannelId = parentMessage?.channelId ?? fetchedParent?.channelId ?? '';
    const res = await fetch(`/api/v1/messages/${parentId}/thread`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, attachments, mentionedUserIds }),
    });
    if (res.ok) {
      const json = await res.json() as { data: MessageDto };
      setReplies((prev) => prev.some((r) => r.id === json.data.id) ? prev : [...prev, json.data]);
      window.dispatchEvent(new CustomEvent('thread-reply-added', { detail: { parentMessageId: parentId } }));
      window.dispatchEvent(new CustomEvent('thread-reply-request', { detail: { channelId: effectiveChannelId, parentMessageId: parentId } }));
    } else {
      toast('답글을 전송할 수 없습니다', 'error');
    }
  }, [parentId, parentMessage?.channelId, fetchedParent?.channelId, toast]);

  const handleEdit = useCallback(async (replyId: string, content: string) => {
    if (!content) return;
    const res = await fetch(`/api/v1/messages/${replyId}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content }),
    });
    if (res.ok) {
      setReplies((prev) => prev.map((r) => r.id === replyId ? { ...r, content, updatedAt: new Date().toISOString() } : r));
    } else {
      toast('답글을 수정할 수 없습니다', 'error');
    }
  }, [toast]);

  const handleDelete = useCallback(async (replyId: string) => {
    const res = await fetch(`/api/v1/messages/${replyId}`, { method: 'DELETE' });
    if (res.ok) {
      setReplies((prev) => prev.filter((r) => r.id !== replyId));
    } else {
      toast('답글을 삭제할 수 없습니다', 'error');
    }
  }, [toast]);

  // 모바일 풀스크린 스레드 헤더 — 채널 헤더식: 뒤로(←) | 스레드 - {채널명} | 내 활동 | 케밥(검색·고정·멤버).
  // 단독 드로어(embedded=false=!hideHeader)에서만 적용. embedded(허브 pane)는 RightSidebarShell이 무시.
  const mobileThreadHeader = (
    <div className="flex h-12 items-center gap-1 border-b border-border-strong bg-surface-panel/50 px-2">
      <button onClick={onClose} aria-label="뒤로" className="shrink-0 rounded-lg p-2.5 text-muted-foreground hover:bg-hover hover:text-foreground-strong">
        <ChevronLeft size={20} />
      </button>
      <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground-strong">
        스레드{channelName ? ` - ${channelName}` : ''}
      </span>
      {!!classId && onOpenActivity && (
        <button onClick={onOpenActivity} aria-label="내 활동" className="relative shrink-0 rounded-lg p-2.5 text-muted-foreground hover:bg-hover hover:text-foreground-strong">
          <AtSign size={16} />
          {activityUnread > 0 && <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-campfire-500" />}
        </button>
      )}
      {channelId && (
        <ChatHeaderActionsMenu
          channelId={channelId}
          isDm={channelType === 'DM'}
          showMembers={channelType !== 'DM'}
          active={{ pin: pinActive, members: membersActive }}
          onSearch={onSearch}
          onTogglePin={onTogglePin ?? noop}
          onToggleMembers={onToggleMembers ?? noop}
        />
      )}
    </div>
  );

  return (
    <RightSidebarShell
      icon={<MessageSquare size={14} />}
      title="스레드"
      count={replies.length}
      onClose={onClose}
      closeLabel="스레드 닫기"
      widthClassName={widthClassName}
      hideHeader={hideHeader}
      // 허브 pane 본문(hideHeader)일 때는 모바일 fixed 드로어/backdrop 대신 pane을 채운다.
      // 채널 답글 아이콘이 여는 단독 드로어는 hideHeader 미전달 → embedded=false → 기존 모바일 드로어 유지.
      embedded={hideHeader}
      // 모바일: 풀스크린 + 우→좌 슬라이드 + 채널식 헤더. 데스크톱은 기존 우측 패널 유지.
      mobileFullScreen={!hideHeader}
      mobileHeader={mobileThreadHeader}
      dropHandlers={drop.dropHandlers}
      dropOverlay={
        drop.isDragOver ? (
          <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-orange-500/10 backdrop-blur-sm">
            <div className="flex flex-col items-center gap-2 rounded-xl border-2 border-dashed border-orange-500/60 bg-surface-panel/90 px-6 py-5 text-orange-700 dark:text-orange-300">
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              <span className="text-sm font-semibold">파일을 놓아주세요</span>
            </div>
          </div>
        ) : null
      }
      footer={
        <ChatInput
          ref={threadInputRef}
          onSend={postThreadReply}
          disabled={false}
          classId={classId}
          // draft/placeholder 키 격리 — 메인 채널 컴포저와 같은 channelId면 useChannelDraft
          // localStorage 키가 겹쳐 입력 중 텍스트가 서로 덮어쓴다. 전송은 parentId 사용.
          channelId={`thread:${parentId}`}
          channelName={channelName}
          channelType={channelType}
        />
      }
    >
      <div className="border-b border-border-strong px-3 py-3">
        {headerParent ? (
          <ThreadMessageRow
            msg={headerParent}
            isGroupStart
            currentUserId={currentUserId}
            onUserMentionClick={onUserMentionClick}
            onGroupMentionClick={onGroupMentionClick}
            onChannelMentionClick={onChannelMentionClick}
            getUserStatus={getUserStatus}
            onSendDM={onSendDM}
            onMention={onMention}
          />
        ) : (
          <div className="h-8 rounded bg-hover/50 animate-pulse" />
        )}
      </div>

      <div className="px-3 py-2">
        {hasMore && (
          <div className="flex justify-center pb-2">
            <button
              onClick={loadMore}
              disabled={isLoadingMore}
              className="text-xs text-muted-foreground hover:text-foreground-strong disabled:opacity-50"
            >
              {isLoadingMore ? '불러오는 중…' : '이전 답글 더 보기'}
            </button>
          </div>
        )}
        {!isLoading && replies.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 text-subtle-foreground">
            <MessageSquare size={32} className="mb-3 opacity-40" />
            <p className="text-sm font-medium">아직 답글이 없습니다</p>
            <p className="mt-1 text-xs text-faint-foreground">대화를 시작해 보세요</p>
          </div>
        )}
        {replies.map((reply, i) => {
          const prev = replies[i - 1];
          const isGroupStart = !prev || prev.userId !== reply.userId;
          const isHighlighted = reply.id === highlightId;
          return (
            <div
              key={reply.id}
              id={`thread-reply-${reply.id}`}
              className={isHighlighted ? 'rounded transition-colors bg-orange-500/10' : undefined}
            >
              <ThreadMessageRow
                msg={reply}
                isGroupStart={isGroupStart}
                currentUserId={currentUserId}
                classId={classId}
                canPin={canPin}
                onUserMentionClick={onUserMentionClick}
                onGroupMentionClick={onGroupMentionClick}
                onChannelMentionClick={onChannelMentionClick}
                getUserStatus={getUserStatus}
                onSendDM={onSendDM}
                onMention={onMention}
                onEdit={handleEdit}
                onDelete={handleDelete}
              />
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>
    </RightSidebarShell>
  );
}
