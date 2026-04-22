'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { MessageList } from './MessageList';
import { ChatInput } from './ChatInput';
import { ThreadPanel } from './ThreadPanel';
import { useMessages } from '../hooks/useMessages';
import { useTypingIndicator } from '../hooks/useTypingIndicator';
import { useToast } from '@/components/ui/Toast';
import type { Socket } from 'socket.io-client';
import type { MessageDto } from '@campfire/shared';

interface ChatPanelProps {
  channelId: string | null;
  channelName: string | null;
  classId: string | null;
  socket: Socket | null;
  onMarkAsRead?: (channelId: string, messageId: string) => void;
  onNavigateDm?: (targetUserId: string) => void;
}

export function ChatPanel({ channelId, channelName, classId, socket, onMarkAsRead, onNavigateDm }: ChatPanelProps) {
  const { data: session } = useSession();
  const { messages, isLoading, hasMore, loadMore, sendMessage, editMessage, deleteMessage } = useMessages(channelId, socket);
  const { typingText, emitTyping } = useTypingIndicator(channelId, socket);
  const [threadMessage, setThreadMessage] = useState<MessageDto | null>(null);
  const { toast } = useToast();
  const chatInputRef = useRef<{ insertText: (text: string) => void } | null>(null);

  const userId = session?.user?.id ?? '';
  const userRole = session?.user?.role ?? '';

  useEffect(() => {
    if (channelId && messages.length > 0 && onMarkAsRead) {
      const latest = messages[0];
      if (latest && !latest.id.startsWith('temp-')) {
        onMarkAsRead(channelId, latest.id);
      }
    }
  }, [channelId, messages, onMarkAsRead]);

  useEffect(() => {
    setThreadMessage(null);
  }, [channelId]);

  const handleOpenThread = useCallback((msg: MessageDto) => {
    setThreadMessage(msg);
  }, []);

  const handleSendDm = useCallback(async (targetUserId: string) => {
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
  }, [onNavigateDm, toast]);

  const handleMention = useCallback((userName: string) => {
    chatInputRef.current?.insertText(`@${userName} `);
  }, []);

  return (
    <div className="flex h-full">
      <div className="flex flex-1 flex-col min-w-0">
        {/* 채널 헤더 — 데스크톱에서만 (모바일은 AppShell 헤더) */}
        <div className="hidden items-center border-b border-zinc-800 px-4 py-2 md:flex">
          <span className="text-sm font-medium text-zinc-300">
            {channelName ? `# ${channelName}` : '채널을 선택하세요'}
          </span>
        </div>

        <MessageList
          messages={messages}
          isLoading={isLoading}
          currentUserId={userId}
          currentUserRole={userRole}
          onEdit={editMessage}
          onDelete={deleteMessage}
          onOpenThread={handleOpenThread}
          onSendDM={handleSendDm}
          onMention={handleMention}
          onLoadMore={loadMore}
          hasMore={hasMore}
        />

        <div className="h-5 px-4">
          {typingText && (
            <span className="text-xs text-zinc-500">{typingText}</span>
          )}
        </div>

        <ChatInput
          ref={chatInputRef}
          onSend={sendMessage}
          onTyping={emitTyping}
          disabled={!channelId}
          classId={classId}
        />
      </div>

      {threadMessage && (
        <ThreadPanel
          parentMessage={threadMessage}
          onClose={() => setThreadMessage(null)}
        />
      )}
    </div>
  );
}
