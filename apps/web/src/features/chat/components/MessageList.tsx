'use client';

import { useState, useRef, useEffect, useMemo, useCallback, memo } from 'react';
import { MessageSquare, Pencil, Pin, Trash2, Copy, Link2 } from 'lucide-react';
import type { MessageDto } from '@campfire/shared';
import { ROLE_LABELS, isManagementRole, type ClassRole } from '@campfire/shared';
import { MarkdownContent } from './MarkdownContent';
import { LinkPreview, extractFirstUrl } from './LinkPreview';
import { FileAttachment } from './FileAttachment';
import { ReactionBar } from './ReactionBar';
import { EmojiPickerButton } from './EmojiPicker';
import { ClickableUser } from '@/components/ui/UserProfilePopup';
import { Avatar } from '@/components/ui/Avatar';
import { useToast } from '@/components/ui/Toast';

interface MessageListProps {
  messages: MessageDto[];
  isLoading: boolean;
  currentUserId: string;
  currentUserRole: string;
  channelId?: string | null;
  onEdit: (messageId: string, content: string) => void;
  onDelete: (messageId: string) => void;
  onOpenThread?: (message: MessageDto) => void;
  onSendDM?: (userId: string) => void;
  onMention?: (userName: string) => void;
  /** @사용자 멘션 클릭 시 — 프로필 팝업 노출용 */
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  /** @@그룹 멘션 클릭 시 — 그룹 팝업 노출용 */
  onGroupMentionClick?: (slug: string, e: React.MouseEvent) => void;
  getUserStatus?: (userId: string) => string;
  onLoadMore?: () => void;
  hasMore?: boolean;
  onReply?: (message: MessageDto) => void;
  targetMessageId?: string | null;
  onRetry?: (failedId: string) => void;
  onDismissFailed?: (failedId: string) => void;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}

function formatFullDateTime(iso: string): string {
  return new Date(iso).toLocaleString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

/** 호버용 짧은 시간 — "01:52" 형태 (아바타 너비 안에 정렬되도록 시·분 모두 2자리). */
function formatTimeShort(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
}

/** 상대 시간 — "방금", "2분 전", "1시간 전", 24시간 이상이면 절대 시간 */
function formatRelativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const sec = Math.floor(diff / 1000);
  if (sec < 60) return '방금';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}분 전`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}시간 전`;
  return formatTime(iso);
}

const ROLE_COLORS: Record<ClassRole, string> = {
  INSTRUCTOR: 'text-yellow-400',
  ASSISTANT: 'text-cyan-400',
  MANAGER: 'text-blue-400',
  MENTOR: 'text-green-400',
  STUDENT: 'text-zinc-200',
};

const ROLE_BADGE_COLORS: Record<ClassRole, string> = {
  INSTRUCTOR: 'bg-yellow-500/20 text-yellow-400',
  ASSISTANT: 'bg-cyan-500/20 text-cyan-400',
  MANAGER: 'bg-blue-500/20 text-blue-400',
  MENTOR: 'bg-green-500/20 text-green-400',
  STUDENT: 'bg-zinc-700/40 text-zinc-300',
};

function isSameGroup(prev: MessageDto | undefined, curr: MessageDto): boolean {
  if (!prev) return false;
  // optimistic 메시지의 userId가 race로 비어있을 수 있음 — 그 경우 직전과 같은 group으로 가정해서
  // ack 전에 잠깐 잘못된 발신자 헤더(아바타/이름)가 표시됐다 사라지는 flicker 차단.
  // ack 후 userId가 정확해지면 다시 정확한 group으로 재계산됨.
  if (curr.id.startsWith('temp-') && !curr.userId) return true;
  if (prev.userId !== curr.userId) return false;
  const diff = new Date(curr.createdAt).getTime() - new Date(prev.createdAt).getTime();
  return Math.abs(diff) < 5 * 60 * 1000;
}

const noop = () => {};

function needsDateSeparator(prev: MessageDto | undefined, curr: MessageDto): boolean {
  if (!prev) return true;
  return formatDate(prev.createdAt) !== formatDate(curr.createdAt);
}

const MessageItem = memo(function MessageItem({
  msg,
  isGroupStart,
  showDateSep,
  currentUserId,
  currentUserRole,
  onEdit,
  onDelete,
  onOpenThread,
  onSendDM,
  onMention,
  onUserMentionClick,
  onGroupMentionClick,
  getUserStatus,
  onReply,
  isHighlighted,
  onRetry,
  onDismissFailed,
  editRequested,
  onEditRequestHandled,
}: {
  msg: MessageDto;
  isGroupStart: boolean;
  showDateSep: boolean;
  currentUserId: string;
  currentUserRole: string;
  onEdit: (messageId: string, content: string) => void;
  onDelete: (messageId: string) => void;
  onOpenThread?: (message: MessageDto) => void;
  onSendDM?: (userId: string) => void;
  onMention?: (userName: string) => void;
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  onGroupMentionClick?: (slug: string, e: React.MouseEvent) => void;
  getUserStatus?: (userId: string) => string;
  onReply?: (message: MessageDto) => void;
  isHighlighted?: boolean;
  onRetry?: (failedId: string) => void;
  onDismissFailed?: (failedId: string) => void;
  editRequested?: boolean;
  onEditRequestHandled?: () => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState(msg.content);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const { toast } = useToast();
  const isOptimistic = msg.id.startsWith('temp-');
  const isFailed = msg.id.startsWith('failed-');
  const isOwner = msg.userId === currentUserId;
  const canDelete = isOwner || currentUserRole === 'ADMIN' || isManagementRole(currentUserRole);
  const isEdited = msg.updatedAt !== msg.createdAt;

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
    const trimmed = editContent.trim();
    if (trimmed && trimmed !== msg.content) {
      onEdit(msg.id, trimmed);
    }
    setIsEditing(false);
  }

  function handleEditKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleEditSubmit(); }
    if (e.key === 'Escape') { setEditContent(msg.content); setIsEditing(false); }
  }

  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function handleTouchStart() {
    if (isOptimistic) return;
    longPressRef.current = setTimeout(() => setShowMobileMenu(true), 500);
  }

  function handleTouchEnd() {
    if (longPressRef.current) clearTimeout(longPressRef.current);
  }

  return (
    <>
      {showDateSep && (
        <div className="my-4 flex items-center gap-3">
          <div className="flex-1 border-t border-zinc-800" />
          <span className="text-[11px] font-medium text-zinc-500">{formatDate(msg.createdAt)}</span>
          <div className="flex-1 border-t border-zinc-800" />
        </div>
      )}
      <div
        id={`msg-${msg.id}`}
        className={`group relative ${isGroupStart ? 'mt-3 pt-1' : 'pt-px'} ${(msg.attachments?.length ?? 0) > 0 ? 'pb-1.5' : 'pb-px'} rounded px-2 transition-colors hover:bg-[#2e3035] ${isOptimistic ? 'opacity-50' : ''} ${isFailed ? 'border-l-2 border-red-500/50 bg-red-950/10' : ''} ${isHighlighted ? 'animate-highlight-flash' : ''}`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchMove={handleTouchEnd}
      >
        {/* 데스크톱: hover 메뉴 */}
        {!isOptimistic && !isEditing && (
          <div className="absolute -top-3.5 right-2 hidden items-center gap-0.5 rounded-lg border border-zinc-700/80 bg-[#232428] p-1 shadow-xl group-hover:flex z-10 animate-fade-in">
            <button onClick={() => onReply?.(msg)} className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white" title="답장">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>
            </button>
            {isOwner && (
              <button onClick={() => { setEditContent(msg.content); setIsEditing(true); }} className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white" title="수정">
                <Pencil size={16} />
              </button>
            )}
            <button
              onClick={() => { navigator.clipboard.writeText(msg.content); toast('복사됨', 'success'); }}
              className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white" title="텍스트 복사"
            >
              <Copy size={16} />
            </button>
            <button
              onClick={() => {
                const link = `${window.location.origin}${window.location.pathname}?msg=${msg.id}`;
                navigator.clipboard.writeText(link);
                toast('메시지 링크 복사됨', 'success');
              }}
              className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white" title="링크 복사"
            >
              <Link2 size={16} />
            </button>
            <button
              onClick={async () => {
                await fetch(`/api/v1/messages/${msg.id}/pin`, { method: 'POST' });
                toast('핀이 토글되었습니다', 'success');
                window.dispatchEvent(new CustomEvent('pin-toggle-request', { detail: { channelId: msg.channelId } }));
              }}
              className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white" title="핀"
            >
              <Pin size={16} />
            </button>
            <EmojiPickerButton onSelect={(emoji) => {
              window.dispatchEvent(new CustomEvent('reaction-toggle-request', { detail: { messageId: msg.id, emoji } }));
            }} />
            <button onClick={() => onOpenThread?.(msg)} className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-zinc-700 hover:text-white" title="스레드">
              <MessageSquare size={16} />
            </button>
            {canDelete && (
              <>
                <div className="mx-0.5 h-4 w-px bg-zinc-700/50" />
                <button onClick={() => { onDelete(msg.id); toast('메시지가 삭제되었습니다', 'success'); }} className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-red-900/50 hover:text-red-400" title="삭제">
                  <Trash2 size={16} />
                </button>
              </>
            )}
          </div>
        )}

        {/* 모바일: 롱프레스 메뉴 */}
        {showMobileMenu && !isOptimistic && (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setShowMobileMenu(false)} />
            <div className="absolute right-2 top-0 z-50 flex flex-col gap-0.5 rounded-lg border border-zinc-700 bg-zinc-800 p-1 shadow-xl">
              <button onClick={() => { onReply?.(msg); setShowMobileMenu(false); }} className="flex items-center gap-2 rounded px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-700">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>
                답장
              </button>
              {isOwner && (
                <button onClick={() => { setEditContent(msg.content); setIsEditing(true); setShowMobileMenu(false); }} className="flex items-center gap-2 rounded px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-700">
                  <Pencil size={14} /> 수정
                </button>
              )}
              {canDelete && (
                <button onClick={() => { onDelete(msg.id); setShowMobileMenu(false); }} className="flex items-center gap-2 rounded px-3 py-2 text-xs text-red-400 hover:bg-zinc-700">
                  <Trash2 size={14} /> 삭제
                </button>
              )}
              <button onClick={() => { navigator.clipboard.writeText(msg.content); toast('복사됨', 'success'); setShowMobileMenu(false); }} className="flex items-center gap-2 rounded px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-700">
                <Copy size={14} /> 텍스트 복사
              </button>
              <button onClick={() => {
                const link = `${window.location.origin}${window.location.pathname}?msg=${msg.id}`;
                navigator.clipboard.writeText(link); toast('링크 복사됨', 'success'); setShowMobileMenu(false);
              }} className="flex items-center gap-2 rounded px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-700">
                <Link2 size={14} /> 링크 복사
              </button>
              <button onClick={() => { onOpenThread?.(msg); setShowMobileMenu(false); }} className="flex items-center gap-2 rounded px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-700">
                <MessageSquare size={14} /> 스레드
              </button>
            </div>
          </>
        )}

        <div className="flex gap-3">
          <div className="w-10 flex-shrink-0">
            {isGroupStart ? (
              <ClickableUser userId={msg.userId} userName={msg.userName || '나'} userAvatarUrl={msg.userAvatarUrl} userStatus={getUserStatus?.(msg.userId)} currentUserId={currentUserId} onSendDM={onSendDM ?? noop} onMention={onMention ?? noop}>
                <Avatar userId={msg.userId} name={msg.userName || '나'} avatarUrl={msg.userAvatarUrl} size="md" />
              </ClickableUser>
            ) : (
              <div className="flex h-full items-center justify-center">
                <span className="hidden whitespace-nowrap text-[10px] text-zinc-600 group-hover:block" title={formatTime(msg.createdAt)}>{formatTimeShort(msg.createdAt)}</span>
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            {isGroupStart && (
              <div className="flex items-center gap-1.5 min-w-0">
                <ClickableUser userId={msg.userId} userName={msg.userName || '나'} userAvatarUrl={msg.userAvatarUrl} userStatus={getUserStatus?.(msg.userId)} currentUserId={currentUserId} onSendDM={onSendDM ?? noop} onMention={onMention ?? noop}>
                  <span className={`text-[15px] font-bold hover:underline ${ROLE_COLORS[msg.userRole as ClassRole] ?? 'text-white'}`}>{msg.userName || '나'}</span>
                </ClickableUser>
                {msg.isBot && (
                  <span className="rounded bg-blue-500/20 px-1.5 py-0.5 text-[9px] font-bold text-blue-400">BOT</span>
                )}
                {msg.userRole && msg.userRole !== 'STUDENT' && ROLE_LABELS[msg.userRole as ClassRole] && (
                  <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${ROLE_BADGE_COLORS[msg.userRole as ClassRole]}`}>{ROLE_LABELS[msg.userRole as ClassRole]}</span>
                )}
                <span className="text-[11px] text-zinc-600 cursor-default shrink-0" title={formatFullDateTime(msg.createdAt)}>{formatRelativeTime(msg.createdAt)}</span>
                {isEdited && !isOptimistic && <span className="text-[10px] text-zinc-600 shrink-0">(수정됨)</span>}
              </div>
            )}

            {!isGroupStart && isEdited && !isOptimistic && (
              <span className="text-[10px] text-zinc-600">(수정됨)</span>
            )}

            {isEditing ? (
              <div className="mt-1">
                <textarea ref={editRef} value={editContent} onChange={(e) => setEditContent(e.target.value)} onKeyDown={handleEditKeyDown}
                  className="w-full resize-none rounded bg-zinc-800 px-2 py-1 text-sm text-white focus:outline-none focus:ring-1 focus:ring-orange-500"
                  rows={Math.min(editContent.split('\n').length + 1, 8)} />
                <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-500">
                  <span>Enter 저장</span><span>·</span><span>Escape 취소</span>
                </div>
              </div>
            ) : (
              <>
                <MarkdownContent
                  content={msg.content}
                  onUserMentionClick={onUserMentionClick}
                  onGroupMentionClick={onGroupMentionClick}
                />
                {(() => { const u = extractFirstUrl(msg.content); return u ? <LinkPreview url={u} /> : null; })()}
              </>
            )}

            {msg.attachments && msg.attachments.length > 0 && (
              <div className="space-y-1">{msg.attachments.map((att) => <FileAttachment key={att.id} attachment={att} />)}</div>
            )}

            {!isOptimistic && !isFailed && <ReactionBar messageId={msg.id} initialReactions={msg.reactions} />}

            {isFailed && (
              <div className="mt-1 flex items-center gap-2 text-xs">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-red-400">
                  <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                <span className="text-red-400">전송 실패</span>
                <button onClick={() => onRetry?.(msg.id)} className="text-orange-400 hover:text-orange-300 hover:underline">재시도</button>
                <span className="text-zinc-700">·</span>
                <button onClick={() => onDismissFailed?.(msg.id)} className="text-zinc-500 hover:text-zinc-300 hover:underline">삭제</button>
              </div>
            )}

            {(msg.replyCount ?? 0) > 0 && (
              <button onClick={() => onOpenThread?.(msg)} className="mt-1 flex items-center gap-1 text-xs text-orange-400 hover:text-orange-300 hover:underline">
                <MessageSquare size={12} /><span>{msg.replyCount}개의 답글</span>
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
      <div className="h-10 w-10 animate-pulse rounded-full bg-zinc-800" />
      <div className="flex-1 space-y-2">
        <div className="flex gap-2">
          <div className="h-3 w-24 animate-pulse rounded bg-zinc-800" />
          <div className="h-3 w-12 animate-pulse rounded bg-zinc-800" />
        </div>
        <div className="h-3 w-3/4 animate-pulse rounded bg-zinc-800" />
        <div className="h-3 w-1/2 animate-pulse rounded bg-zinc-800" />
      </div>
    </div>
  );
}

export function MessageList({ messages, isLoading, currentUserId, currentUserRole, channelId, onEdit, onDelete, onOpenThread, onSendDM, onMention, onUserMentionClick, onGroupMentionClick, getUserStatus, onLoadMore, hasMore, onReply, targetMessageId, onRetry, onDismissFailed }: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [newMsgCount, setNewMsgCount] = useState(0);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const isNearBottomRef = useRef(true);
  // "NEW" 라인 — 채널 진입 시 마지막으로 본 메시지 ID 저장
  const seenBoundaryRef = useRef<string | null>(null);
  const [newLineAfterMsgId, setNewLineAfterMsgId] = useState<string | null>(null);
  const prevChannelRef = useRef(channelId);
  const prevScrollHeightRef = useRef(0);
  const isLoadingMoreRef = useRef(false);
  const [editRequestId, setEditRequestId] = useState<string | null>(null);
  // 첫 진입 스크롤 안정화 — 끝나기 전엔 컨테이너를 visibility:hidden 유지하여
  // lazy load(이미지·링크프리뷰)로 인한 height 변화를 사용자가 보지 않게 함
  const [isInitialScrollDone, setIsInitialScrollDone] = useState(true);
  const isInitialScrollDoneRef = useRef(true);

  // ↑키로 마지막 내 메시지 수정 요청 수신
  useEffect(() => {
    function handleEditLast() {
      // 최신순(messages[0])에서 내 메시지 중 가장 최근 것 찾기
      const lastOwn = messages.find((m) => m.userId === currentUserId && !m.id.startsWith('temp-') && !m.id.startsWith('failed-'));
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
    }
  }, [channelId]);

  // 초기 로드 완료 시 하단 스크롤
  useEffect(() => {
    if (!isLoading && sorted.length > 0 && scrollRef.current) {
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
  }, [isLoading, sorted.length]);

  // 초기 로드 완료 후 "seen boundary" 설정 — 이후 메시지가 NEW 라인 아래로
  useEffect(() => {
    if (!isLoading && sorted.length > 0 && !seenBoundaryRef.current) {
      const latestId = sorted[sorted.length - 1]?.id;
      if (latestId && !latestId.startsWith('temp-')) {
        seenBoundaryRef.current = latestId;
      }
    }
  }, [isLoading, sorted]);

  // 새 메시지 추가 시 하단에 있으면 자동 스크롤, 아니면 카운터 증가 + NEW 라인
  const prevMsgCountRef = useRef(sorted.length);
  useEffect(() => {
    const added = sorted.length - prevMsgCountRef.current;
    if (added > 0) {
      if (isNearBottomRef.current) {
        requestAnimationFrame(() => {
          bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
        });
        setNewMsgCount(0);
        // 하단에 있으면 NEW 라인 제거 (이미 봤으니)
        setNewLineAfterMsgId(null);
        seenBoundaryRef.current = sorted[sorted.length - 1]?.id ?? null;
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

  // targetMessageId로 스크롤 이동 + 하이라이트
  useEffect(() => {
    if (!targetMessageId || isLoading) return;
    const exists = sorted.some((m) => m.id === targetMessageId);
    if (!exists) return;

    requestAnimationFrame(() => {
      const el = document.getElementById(`msg-${targetMessageId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setHighlightId(targetMessageId);
        // 2초는 사용자가 어느 메시지가 대상인지 인지하기 전에 사라지는 케이스 다수.
        // 4초로 연장 — 알림 클릭 후 컨텍스트 파악 시간 확보.
        setTimeout(() => setHighlightId(null), 4000);
      }
    });
  }, [targetMessageId, isLoading, sorted]);

  // 링크 프리뷰 / 첨부 이미지 로드 완료 시 — 하단 근처면 스크롤 재맞춤.
  // (이미지는 lazy load라 DOM 진입 시점엔 height 0 → 첫 scrollIntoView가 텍스트까지만 내려감)
  useEffect(() => {
    function handleLazyLoaded() {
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
    isNearBottomRef.current = distFromBottom < 100;
    setShowScrollBtn(distFromBottom > 300);

    // 상단 도달 시 이전 메시지 로드
    if (el.scrollTop < 50 && hasMore && onLoadMore && !isLoadingMoreRef.current) {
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

  if (isLoading && messages.length === 0) {
    return (
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {Array.from({ length: 6 }).map((_, i) => <MessageSkeleton key={i} />)}
      </div>
    );
  }

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center text-zinc-500 animate-fade-in">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-zinc-800/50 border border-zinc-700/30">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-zinc-600">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
        </div>
        <p className="text-sm font-medium text-zinc-400">아직 메시지가 없습니다</p>
        <p className="mt-1 text-xs text-zinc-600">첫 메시지를 보내 대화를 시작해보세요</p>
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
          const showNewLine = newLineAfterMsgId && prevMsg?.id === newLineAfterMsgId;

          return (
            <div key={msg.id}>
              {showNewLine && (
                <div className="my-2 flex items-center gap-2">
                  <div className="flex-1 border-t border-orange-500/60" />
                  <span className="text-[10px] font-bold text-orange-400">NEW</span>
                  <div className="flex-1 border-t border-orange-500/60" />
                </div>
              )}
            <MessageItem
              msg={msg}
              isGroupStart={isGroupStart}
              showDateSep={showDateSep}
              currentUserId={currentUserId}
              currentUserRole={currentUserRole}
              onEdit={onEdit}
              onDelete={onDelete}
              onOpenThread={onOpenThread}
              onSendDM={onSendDM}
              onMention={onMention}
              onUserMentionClick={onUserMentionClick}
              onGroupMentionClick={onGroupMentionClick}
              getUserStatus={getUserStatus}
              onReply={onReply}
              isHighlighted={msg.id === highlightId}
              onRetry={onRetry}
              onDismissFailed={onDismissFailed}
              editRequested={editRequestId === msg.id}
              onEditRequestHandled={() => setEditRequestId(null)}
            />
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {showScrollBtn && (
        <button onClick={scrollToBottom} className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full bg-orange-600 px-4 py-1.5 text-xs font-medium text-white shadow-lg hover:bg-orange-500 transition-colors">
          {newMsgCount > 0 ? `${newMsgCount}개의 새 메시지 ↓` : '최하단으로 이동 ↓'}
        </button>
      )}
    </div>
  );
}
