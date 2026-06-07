'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Trash2, MessageSquare } from 'lucide-react';
import { MarkdownContent } from './MarkdownContent';
import { FileAttachment } from './FileAttachment';
import { ReactionBar } from './ReactionBar';
import { EmojiPickerButton } from './EmojiPicker';
import { ChatInput, type ChatInputHandle } from './ChatInput';
import { useFileDropZone } from '../hooks/useFileDropZone';
import { Avatar } from '@/components/ui/Avatar';
import { ClickableUser } from '@/components/ui/UserProfilePopup';
import { getRoleColorClass, getMessageDisplayName, formatRelativeTime, getEditTextareaRows } from './_lib';
import type { MessageDto } from '@campfire/shared';
import { RightSidebarShell } from './RightSidebarShell';
import { useToast } from '@/components/ui/Toast';

interface ThreadPanelProps {
  parentMessage?: MessageDto;
  /** parentMessage가 없을 때 사용. thread GET 응답의 parent를 헤더 소스로 사용함. */
  parentMessageId?: string;
  /** 지정된 답글을 열자마자 스크롤+하이라이트 */
  highlightReplyId?: string;
  currentUserId?: string;
  classId?: string | null;
  channelName?: string | null;
  channelType?: string;
  onClose: () => void;
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  onGroupMentionClick?: (token: string, e: React.MouseEvent) => void;
  onChannelMentionClick?: (channelId: string) => void;
  getUserStatus?: (userId: string) => string;
  onSendDM?: (userId: string) => void;
  onMention?: (userName: string) => void;
}

const noop = () => {};

function ThreadMessageRow({
  msg, isGroupStart, currentUserId, onUserMentionClick, onGroupMentionClick, onChannelMentionClick, getUserStatus, onSendDM, onMention, onEdit, onDelete,
}: {
  msg: MessageDto;
  isGroupStart: boolean;
  currentUserId?: string;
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

  return (
    <div className="group/reply relative flex gap-3 px-1 py-1">
      <div className="w-7 flex-shrink-0">
        {isGroupStart ? (
          <ClickableUser userId={msg.userId} userName={getMessageDisplayName(msg.userName)} userAvatarUrl={msg.userAvatarUrl} userRole={msg.userRole ?? undefined} userStatus={getUserStatus?.(msg.userId)} currentUserId={currentUserId ?? ''} onSendDM={onSendDM ?? noop} onMention={onMention ?? noop}>
            <Avatar userId={msg.userId} name={getMessageDisplayName(msg.userName)} avatarUrl={msg.userAvatarUrl} size="sm" />
          </ClickableUser>
        ) : null}
      </div>
      <div className="min-w-0 flex-1">
        {isGroupStart && (
          <div className="flex items-baseline gap-2">
            <ClickableUser userId={msg.userId} userName={getMessageDisplayName(msg.userName)} userAvatarUrl={msg.userAvatarUrl} userRole={msg.userRole ?? undefined} userStatus={getUserStatus?.(msg.userId)} currentUserId={currentUserId ?? ''} onSendDM={onSendDM ?? noop} onMention={onMention ?? noop}>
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
            <div className="mt-1 flex items-center gap-2 text-[11px] text-subtle-foreground">
              <span>Enter 저장</span><span>·</span><span>Shift+Enter 줄바꿈</span><span>·</span><span>Escape 취소</span>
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
    </div>
  );
}

export function ThreadPanel({
  parentMessage, parentMessageId, highlightReplyId, currentUserId, classId, channelName, channelType,
  onClose, onUserMentionClick, onGroupMentionClick, onChannelMentionClick, getUserStatus, onSendDM, onMention,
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

  const postThreadReply = useCallback(async (content: string, attachments?: { fileName: string; fileSize: number; mimeType: string; url: string }[]) => {
    const effectiveChannelId = parentMessage?.channelId ?? fetchedParent?.channelId ?? '';
    const res = await fetch(`/api/v1/messages/${parentId}/thread`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, attachments }),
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

  return (
    <RightSidebarShell
      icon={<MessageSquare size={14} />}
      title="스레드"
      count={replies.length}
      onClose={onClose}
      closeLabel="스레드 닫기"
      widthClassName="md:w-[420px]"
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
