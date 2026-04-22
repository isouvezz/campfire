'use client';

import { useState, useRef, useEffect } from 'react';
import { MessageSquare, Pencil, Pin, Trash2 } from 'lucide-react';
import type { MessageDto } from '@campfire/shared';
import { MarkdownContent } from './MarkdownContent';
import { FileAttachment } from './FileAttachment';
import { ReactionBar } from './ReactionBar';
import { EmojiPickerButton } from './EmojiPicker';

interface MessageListProps {
  messages: MessageDto[];
  isLoading: boolean;
  currentUserId: string;
  currentUserRole: string;
  onEdit: (messageId: string, content: string) => void;
  onDelete: (messageId: string) => void;
  onOpenThread?: (message: MessageDto) => void;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}

function MessageItem({
  msg,
  currentUserId,
  currentUserRole,
  onEdit,
  onDelete,
  onOpenThread,
}: {
  msg: MessageDto;
  currentUserId: string;
  currentUserRole: string;
  onEdit: (messageId: string, content: string) => void;
  onDelete: (messageId: string) => void;
  onOpenThread?: (message: MessageDto) => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState(msg.content);
  const editRef = useRef<HTMLTextAreaElement>(null);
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
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleEditSubmit();
    }
    if (e.key === 'Escape') {
      setEditContent(msg.content);
      setIsEditing(false);
    }
  }

  return (
    <div className={`group relative rounded px-2 py-1 hover:bg-zinc-800/50 ${isOptimistic ? 'opacity-50' : ''}`}>
      {/* 액션 버튼 — hover 시 표시 */}
      {!isOptimistic && !isEditing && (
        <div className="absolute -top-3 right-2 hidden gap-0.5 rounded border border-zinc-700 bg-zinc-800 p-0.5 shadow-lg group-hover:flex">
          {isOwner && (
            <button
              onClick={() => { setEditContent(msg.content); setIsEditing(true); }}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-white"
              title="수정"
            >
              <Pencil size={14} />
            </button>
          )}
          {canDelete && (
            <button
              onClick={() => onDelete(msg.id)}
              className="rounded p-1 text-zinc-400 hover:bg-red-900/50 hover:text-red-400"
              title="삭제"
            >
              <Trash2 size={14} />
            </button>
          )}
          <button
            onClick={async () => {
              await fetch(`/api/v1/messages/${msg.id}/pin`, { method: 'POST' });
            }}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-white"
            title="핀 고정"
          >
            <Pin size={14} />
          </button>
          <EmojiPickerButton
            onSelect={async (emoji) => {
              await fetch(`/api/v1/messages/${msg.id}/reactions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ emoji }),
              });
            }}
          />
          <button
            onClick={() => onOpenThread?.(msg)}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-white"
            title="스레드"
          >
            <MessageSquare size={14} />
          </button>
        </div>
      )}

      <div className="flex items-baseline gap-2">
        <span className="text-sm font-medium text-orange-400">
          {msg.userName || '나'}
        </span>
        <span className="text-[10px] text-zinc-600">
          {formatTime(msg.createdAt)}
        </span>
        {isEdited && !isOptimistic && (
          <span className="text-[10px] text-zinc-600">(수정됨)</span>
        )}
      </div>

      {isEditing ? (
        <div className="mt-1">
          <textarea
            ref={editRef}
            value={editContent}
            onChange={(e) => setEditContent(e.target.value)}
            onKeyDown={handleEditKeyDown}
            className="w-full resize-none rounded bg-zinc-800 px-2 py-1 text-sm text-white focus:outline-none focus:ring-1 focus:ring-orange-500"
            rows={Math.min(editContent.split('\n').length + 1, 8)}
          />
          <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-500">
            <span>Enter 저장</span>
            <span>·</span>
            <span>Escape 취소</span>
          </div>
        </div>
      ) : (
        <MarkdownContent content={msg.content} />
      )}

      {/* 첨부파일 */}
      {msg.attachments && msg.attachments.length > 0 && (
        <div className="space-y-1">
          {msg.attachments.map((att) => (
            <FileAttachment key={att.id} attachment={att} />
          ))}
        </div>
      )}

      {/* 반응 */}
      {!isOptimistic && <ReactionBar messageId={msg.id} />}

      {/* 답글 수 표시 */}
      {(msg.replyCount ?? 0) > 0 && (
        <button
          onClick={() => onOpenThread?.(msg)}
          className="mt-0.5 text-xs text-blue-400 hover:underline"
        >
          {msg.replyCount}개의 답글
        </button>
      )}
    </div>
  );
}

export function MessageList({ messages, isLoading, currentUserId, currentUserRole, onEdit, onDelete, onOpenThread }: MessageListProps) {
  if (isLoading && messages.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center text-zinc-500">
        메시지 로딩 중...
      </div>
    );
  }

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center text-zinc-500">
        아직 메시지가 없습니다. 첫 메시지를 보내보세요!
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col-reverse overflow-y-auto px-4 py-2">
      {messages.map((msg) => (
        <MessageItem
          key={msg.id}
          msg={msg}
          currentUserId={currentUserId}
          currentUserRole={currentUserRole}
          onEdit={onEdit}
          onDelete={onDelete}
          onOpenThread={onOpenThread}
        />
      ))}
    </div>
  );
}
