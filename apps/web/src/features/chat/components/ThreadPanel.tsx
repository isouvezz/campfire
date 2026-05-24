'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Trash2, MessageSquare } from 'lucide-react';
import { MarkdownContent } from './MarkdownContent';
import { FileAttachment } from './FileAttachment';
import { ReactionBar } from './ReactionBar';
import { EmojiPickerButton } from './EmojiPicker';
import { ChatInput } from './ChatInput';
import { Avatar } from '@/components/ui/Avatar';
import { ClickableUser } from '@/components/ui/UserProfilePopup';
import { getRoleColorClass, getMessageDisplayName, formatRelativeTime, getEditTextareaRows } from './_lib';
import type { MessageDto } from '@campfire/shared';
import { RightSidebarShell } from './RightSidebarShell';
import { useToast } from '@/components/ui/Toast';

interface ThreadPanelProps {
  parentMessage: MessageDto;
  currentUserId?: string;
  classId?: string | null;
  channelName?: string | null;
  channelType?: string;
  onClose: () => void;
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  onGroupMentionClick?: (slug: string, e: React.MouseEvent) => void;
  getUserStatus?: (userId: string) => string;
  onSendDM?: (userId: string) => void;
  onMention?: (userName: string) => void;
}

const noop = () => {};

function ThreadMessageRow({
  msg, isGroupStart, currentUserId, onUserMentionClick, onGroupMentionClick, getUserStatus, onSendDM, onMention, onEdit, onDelete,
}: {
  msg: MessageDto;
  isGroupStart: boolean;
  currentUserId?: string;
  onUserMentionClick?: (name: string, e: React.MouseEvent) => void;
  onGroupMentionClick?: (slug: string, e: React.MouseEvent) => void;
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
      <div className="w-9 flex-shrink-0">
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
            <span className="text-[10px] text-zinc-600">{formatRelativeTime(msg.createdAt)}</span>
            {isEdited && <span className="text-[10px] text-zinc-600">(수정됨)</span>}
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
              className="w-full resize-none rounded bg-zinc-800 px-2 py-1 text-sm text-white focus:outline-none focus:ring-1 focus:ring-orange-500"
            />
            <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-500">
              <span>Enter 저장</span><span>·</span><span>Shift+Enter 줄바꿈</span><span>·</span><span>Escape 취소</span>
            </div>
          </div>
        ) : (
          <>
            <MarkdownContent content={msg.content} onUserMentionClick={onUserMentionClick} onGroupMentionClick={onGroupMentionClick} />
            {msg.attachments && msg.attachments.length > 0 && (
              <div className="space-y-1">{msg.attachments.map((att) => <FileAttachment key={att.id} attachment={att} />)}</div>
            )}
            <ReactionBar messageId={msg.id} initialReactions={msg.reactions} />
          </>
        )}
      </div>

      {!isEditing && (
        <div className="absolute -top-3 right-1 hidden items-center gap-0.5 rounded-lg border border-zinc-700/80 bg-[#232428] p-1 shadow-xl group-hover/reply:flex group-focus-within/reply:flex">
          <EmojiPickerButton onSelect={(emoji) => {
            window.dispatchEvent(new CustomEvent('reaction-toggle-request', { detail: { messageId: msg.id, emoji } }));
          }} />
          {isOwn && (
            <>
              <button onClick={() => { setEditContent(msg.content); setIsEditing(true); }} className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-700 hover:text-white" title="수정" aria-label="수정"><Pencil size={14} /></button>
              <button onClick={() => onDelete?.(msg.id)} className="rounded-md p-1.5 text-zinc-400 hover:bg-red-900/50 hover:text-red-400" title="삭제" aria-label="삭제"><Trash2 size={14} /></button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function ThreadPanel({
  parentMessage, currentUserId, classId, channelName, channelType,
  onClose, onUserMentionClick, onGroupMentionClick, getUserStatus, onSendDM, onMention,
}: ThreadPanelProps) {
  const { toast } = useToast();
  const [replies, setReplies] = useState<MessageDto[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const cancelledRef = useRef(false);
  const fetchingRef = useRef(false);

  const fetchReplies = useCallback(async () => {
    if (fetchingRef.current) return;
    fetchingRef.current = true;
    try {
      setIsLoading(true);
      const res = await fetch(`/api/v1/messages/${parentMessage.id}/thread?limit=50`);
      if (cancelledRef.current) return;
      if (res.ok) {
        const json = await res.json() as { data: MessageDto[]; meta?: { pagination?: { nextCursor: string | null; hasMore: boolean } } };
        if (!cancelledRef.current) {
          setReplies(json.data);
          setNextCursor(json.meta?.pagination?.nextCursor ?? null);
          setHasMore(json.meta?.pagination?.hasMore ?? false);
        }
      }
    } catch { /* network */ } finally {
      fetchingRef.current = false;
      if (!cancelledRef.current) setIsLoading(false);
    }
  }, [parentMessage.id]);

  const loadMore = useCallback(async () => {
    if (!hasMore || !nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const res = await fetch(`/api/v1/messages/${parentMessage.id}/thread?limit=50&cursor=${nextCursor}`);
      if (res.ok) {
        const json = await res.json() as { data: MessageDto[]; meta?: { pagination?: { nextCursor: string | null; hasMore: boolean } } };
        setReplies((prev) => [...json.data, ...prev]);
        setNextCursor(json.meta?.pagination?.nextCursor ?? null);
        setHasMore(json.meta?.pagination?.hasMore ?? false);
      }
    } catch { /* network */ } finally {
      setIsLoadingMore(false);
    }
  }, [hasMore, nextCursor, isLoadingMore, parentMessage.id]);

  useEffect(() => {
    cancelledRef.current = false;
    fetchReplies();
    return () => { cancelledRef.current = true; };
  }, [fetchReplies]);

  useEffect(() => {
    function handleThreadReplied(e: Event) {
      const detail = (e as CustomEvent).detail as { parentMessageId: string };
      if (detail.parentMessageId === parentMessage.id) fetchReplies();
    }
    window.addEventListener('thread-replied', handleThreadReplied);
    return () => window.removeEventListener('thread-replied', handleThreadReplied);
  }, [parentMessage.id, fetchReplies]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [replies.length]);

  const postThreadReply = useCallback(async (content: string, attachments?: { fileName: string; fileSize: number; mimeType: string; url: string }[]) => {
    const res = await fetch(`/api/v1/messages/${parentMessage.id}/thread`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, attachments }),
    });
    if (res.ok) {
      const json = await res.json() as { data: MessageDto };
      setReplies((prev) => prev.some((r) => r.id === json.data.id) ? prev : [...prev, json.data]);
      window.dispatchEvent(new CustomEvent('thread-reply-added', { detail: { parentMessageId: parentMessage.id } }));
      window.dispatchEvent(new CustomEvent('thread-reply-request', { detail: { channelId: parentMessage.channelId, parentMessageId: parentMessage.id } }));
    } else {
      toast('답글을 전송할 수 없습니다', 'error');
    }
  }, [parentMessage.id, parentMessage.channelId, toast]);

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
      footer={
        <div className="p-2">
          <ChatInput
            onSend={postThreadReply}
            disabled={false}
            classId={classId}
            // draft/placeholder 키 격리 — 메인 채널 컴포저와 같은 channelId면 useChannelDraft
            // localStorage 키가 겹쳐 입력 중 텍스트가 서로 덮어쓴다. 전송은 parentMessage.id 사용.
            channelId={`thread:${parentMessage.id}`}
            channelName={channelName}
            channelType={channelType}
          />
        </div>
      }
    >
      <div className="border-b border-[#202225] px-3 py-3">
        <ThreadMessageRow
          msg={parentMessage}
          isGroupStart
          currentUserId={currentUserId}
          onUserMentionClick={onUserMentionClick}
          onGroupMentionClick={onGroupMentionClick}
          getUserStatus={getUserStatus}
          onSendDM={onSendDM}
          onMention={onMention}
        />
      </div>

      <div className="px-3 py-2">
        {hasMore && (
          <div className="flex justify-center pb-2">
            <button
              onClick={loadMore}
              disabled={isLoadingMore}
              className="text-xs text-zinc-400 hover:text-white disabled:opacity-50"
            >
              {isLoadingMore ? '불러오는 중…' : '이전 답글 더 보기'}
            </button>
          </div>
        )}
        {!isLoading && replies.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 text-zinc-500">
            <MessageSquare size={32} className="mb-3 opacity-40" />
            <p className="text-sm font-medium">아직 답글이 없습니다</p>
            <p className="mt-1 text-xs text-zinc-600">대화를 시작해 보세요</p>
          </div>
        )}
        {replies.map((reply, i) => {
          const prev = replies[i - 1];
          const isGroupStart = !prev || prev.userId !== reply.userId;
          return (
            <ThreadMessageRow
              key={reply.id}
              msg={reply}
              isGroupStart={isGroupStart}
              currentUserId={currentUserId}
              onUserMentionClick={onUserMentionClick}
              onGroupMentionClick={onGroupMentionClick}
              getUserStatus={getUserStatus}
              onSendDM={onSendDM}
              onMention={onMention}
              onEdit={handleEdit}
              onDelete={handleDelete}
            />
          );
        })}
        <div ref={bottomRef} />
      </div>
    </RightSidebarShell>
  );
}
