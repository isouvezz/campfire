'use client';

import { useState, useRef, useEffect, useMemo, useCallback, memo } from 'react';
import { MessageSquare, Pencil, Pin, Trash2 } from 'lucide-react';
import type { MessageDto } from '@campfire/shared';
import { MarkdownContent } from './MarkdownContent';
import { FileAttachment } from './FileAttachment';
import { ReactionBar } from './ReactionBar';
import { EmojiPickerButton } from './EmojiPicker';
import { ClickableUser } from '@/components/ui/UserProfilePopup';
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';
import { useToast } from '@/components/ui/Toast';

interface MessageListProps {
  messages: MessageDto[];
  isLoading: boolean;
  currentUserId: string;
  currentUserRole: string;
  channelId?: string | null;
  getUserStatus?: (userId: string) => string;
  onEdit: (messageId: string, content: string) => void;
  onDelete: (messageId: string) => void;
  onOpenThread?: (message: MessageDto) => void;
  onSendDM?: (userId: string) => void;
  onMention?: (userName: string) => void;
  onLoadMore?: () => void;
  hasMore?: boolean;
  onReply?: (message: MessageDto) => void;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric' });
}

function isSameGroup(prev: MessageDto | undefined, curr: MessageDto): boolean {
  if (!prev) return false;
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
  getUserStatus,
  onEdit,
  onDelete,
  onOpenThread,
  onSendDM,
  onMention,
  onReply,
}: {
  msg: MessageDto;
  isGroupStart: boolean;
  showDateSep: boolean;
  currentUserId: string;
  currentUserRole: string;
  getUserStatus?: (userId: string) => string;
  onEdit: (messageId: string, content: string) => void;
  onDelete: (messageId: string) => void;
  onOpenThread?: (message: MessageDto) => void;
  onSendDM?: (userId: string) => void;
  onMention?: (userName: string) => void;
  onReply?: (message: MessageDto) => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState(msg.content);
  const editRef = useRef<HTMLTextAreaElement>(null);
  const { toast } = useToast();
  const isOptimistic = msg.id.startsWith('temp-');
  const isOwner = msg.userId === currentUserId;
  const canDelete = isOwner || currentUserRole === 'ADMIN' || currentUserRole === 'INSTRUCTOR';
  const isEdited = msg.updatedAt !== msg.createdAt;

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
        className={`group relative ${isGroupStart ? 'mt-4 pt-0.5' : 'py-0.5'} rounded px-2 hover:bg-zinc-800/30 ${isOptimistic ? 'opacity-50' : ''}`}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
        onTouchMove={handleTouchEnd}
      >
        {/* 데스크톱: hover 메뉴 */}
        {!isOptimistic && !isEditing && (
          <div className="absolute -top-3 right-2 hidden gap-0.5 rounded border border-zinc-700 bg-zinc-800 p-0.5 shadow-lg group-hover:flex z-10">
            <button onClick={() => onReply?.(msg)} className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-white" title="답장">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>
            </button>
            {isOwner && (
              <button onClick={() => { setEditContent(msg.content); setIsEditing(true); }} className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-white" title="수정">
                <Pencil size={14} />
              </button>
            )}
            {canDelete && (
              <button onClick={() => { onDelete(msg.id); toast('메시지가 삭제되었습니다', 'success'); }} className="rounded p-1 text-zinc-400 hover:bg-red-900/50 hover:text-red-400" title="삭제">
                <Trash2 size={14} />
              </button>
            )}
            <button
              onClick={async () => {
                await fetch(`/api/v1/messages/${msg.id}/pin`, { method: 'POST' });
                toast('핀이 토글되었습니다', 'success');
                // 소켓으로 핀 변경 알림
                window.dispatchEvent(new CustomEvent('pin-toggle-request', { detail: { channelId: msg.channelId } }));
              }}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-white" title="핀"
            >
              <Pin size={14} />
            </button>
            <EmojiPickerButton onSelect={(emoji) => {
              window.dispatchEvent(new CustomEvent('reaction-toggle-request', { detail: { messageId: msg.id, emoji } }));
            }} />
            <button onClick={() => onOpenThread?.(msg)} className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-white" title="스레드">
              <MessageSquare size={14} />
            </button>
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
              <button onClick={() => { onOpenThread?.(msg); setShowMobileMenu(false); }} className="flex items-center gap-2 rounded px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-700">
                <MessageSquare size={14} /> 스레드
              </button>
            </div>
          </>
        )}

        <div className="flex gap-3">
          <div className="w-10 flex-shrink-0">
            {isGroupStart ? (
              <ClickableUser userId={msg.userId} userName={msg.userName || '나'} userStatus={getUserStatus?.(msg.userId)} currentUserId={currentUserId} onSendDM={onSendDM ?? noop} onMention={onMention ?? noop}>
                <AvatarWithStatus userId={msg.userId} name={msg.userName || '나'} status={getUserStatus?.(msg.userId)} size="md" />
              </ClickableUser>
            ) : (
              <div className="flex h-full items-center justify-center">
                <span className="hidden text-[10px] text-zinc-600 group-hover:block">{formatTime(msg.createdAt)}</span>
              </div>
            )}
          </div>

          <div className="min-w-0 flex-1">
            {isGroupStart && (
              <div className="flex items-baseline gap-2">
                <ClickableUser userId={msg.userId} userName={msg.userName || '나'} userStatus={getUserStatus?.(msg.userId)} currentUserId={currentUserId} onSendDM={onSendDM ?? noop} onMention={onMention ?? noop}>
                  <span className="text-sm font-semibold text-orange-400 hover:underline">{msg.userName || '나'}</span>
                </ClickableUser>
                {msg.isBot && (
                  <span className="rounded bg-purple-500/20 px-1 py-0.5 text-[9px] font-bold text-purple-400">BOT</span>
                )}
                <span className="text-[11px] text-zinc-600">{formatTime(msg.createdAt)}</span>
                {isEdited && !isOptimistic && <span className="text-[10px] text-zinc-600">(수정됨)</span>}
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
              <MarkdownContent content={msg.content} />
            )}

            {msg.attachments && msg.attachments.length > 0 && (
              <div className="space-y-1">{msg.attachments.map((att) => <FileAttachment key={att.id} attachment={att} />)}</div>
            )}

            {!isOptimistic && <ReactionBar messageId={msg.id} initialReactions={msg.reactions} />}

            {(msg.replyCount ?? 0) > 0 && (
              <button onClick={() => onOpenThread?.(msg)} className="mt-1 flex items-center gap-1 text-xs text-blue-400 hover:underline">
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

export function MessageList({ messages, isLoading, currentUserId, currentUserRole, channelId, getUserStatus, onEdit, onDelete, onOpenThread, onSendDM, onMention, onLoadMore, hasMore, onReply }: MessageListProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const isNearBottomRef = useRef(true);
  const prevChannelRef = useRef(channelId);
  const prevScrollHeightRef = useRef(0);
  const isLoadingMoreRef = useRef(false);

  // 메시지를 오래된 순서(위→아래)로
  const sorted = useMemo(() => [...messages].reverse(), [messages]);

  // 채널 변경 시 하단 스크롤
  useEffect(() => {
    if (channelId !== prevChannelRef.current) {
      prevChannelRef.current = channelId;
      requestAnimationFrame(() => {
        bottomRef.current?.scrollIntoView();
      });
    }
  }, [channelId, sorted.length]);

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
      // 첫 로드 시 하단
      bottomRef.current?.scrollIntoView();
    }
  }, [isLoading, sorted.length]);

  // 새 메시지 추가 시 하단에 있으면 자동 스크롤
  const prevMsgCountRef = useRef(sorted.length);
  useEffect(() => {
    if (sorted.length > prevMsgCountRef.current && isNearBottomRef.current) {
      requestAnimationFrame(() => {
        bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
      });
    }
    prevMsgCountRef.current = sorted.length;
  }, [sorted.length]);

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
      <div className="flex flex-1 flex-col items-center justify-center text-zinc-500">
        <div className="mb-2 text-4xl">💬</div>
        <p className="text-sm">아직 메시지가 없습니다</p>
        <p className="text-xs text-zinc-600">첫 메시지를 보내보세요!</p>
      </div>
    );
  }

  return (
    <div className="relative flex-1 overflow-hidden">
      <div ref={scrollRef} className="absolute inset-0 overflow-y-auto px-2 py-2" onScroll={handleScroll} role="log" aria-live="polite" aria-label="메시지 목록">
        {sorted.map((msg, i) => {
          const prevMsg = sorted[i - 1];
          const isGroupStart = !isSameGroup(prevMsg, msg);
          const showDateSep = needsDateSeparator(prevMsg, msg);

          return (
            <MessageItem
              key={msg.id}
              msg={msg}
              isGroupStart={isGroupStart}
              showDateSep={showDateSep}
              currentUserId={currentUserId}
              currentUserRole={currentUserRole}
              getUserStatus={getUserStatus}
              onEdit={onEdit}
              onDelete={onDelete}
              onOpenThread={onOpenThread}
              onSendDM={onSendDM}
              onMention={onMention}
              onReply={onReply}
            />
          );
        })}
        <div ref={bottomRef} />
      </div>

      {showScrollBtn && (
        <button onClick={scrollToBottom} className="absolute bottom-4 left-1/2 z-10 -translate-x-1/2 rounded-full bg-orange-600 px-4 py-1.5 text-xs font-medium text-white shadow-lg hover:bg-orange-500">
          새 메시지 ↓
        </button>
      )}
    </div>
  );
}
