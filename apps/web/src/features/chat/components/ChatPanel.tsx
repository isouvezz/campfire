'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { MessageList } from './MessageList';
import { ChatInput } from './ChatInput';
import { ThreadPanel } from './ThreadPanel';
import { useMessages } from '../hooks/useMessages';
import { useTypingIndicator } from '../hooks/useTypingIndicator';
import type { Socket } from 'socket.io-client';
import type { MessageDto } from '@campfire/shared';

interface ChatPanelProps {
  channelId: string | null;
  channelName: string | null;
  classId: string | null;
  socket: Socket | null;
  onMarkAsRead?: (channelId: string, messageId: string) => void;
}

export function ChatPanel({ channelId, channelName, classId, socket, onMarkAsRead }: ChatPanelProps) {
  const { data: session } = useSession();
  const { messages, isLoading, sendMessage, editMessage, deleteMessage } = useMessages(channelId, socket);
  const { typingText, emitTyping } = useTypingIndicator(channelId, socket);
  const [threadMessage, setThreadMessage] = useState<MessageDto | null>(null);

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

  // 채널 변경 시 스레드 패널 닫기
  useEffect(() => {
    setThreadMessage(null);
  }, [channelId]);

  const handleOpenThread = useCallback((msg: MessageDto) => {
    setThreadMessage(msg);
  }, []);

  return (
    <div className="flex h-full">
      {/* 메인 채팅 영역 */}
      <div className="flex flex-1 flex-col">
        <div className="flex items-center border-b border-zinc-800 px-4 py-2">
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
          onSendDM={async (targetUserId) => {
            const res = await fetch('/api/v1/dm', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ targetUserId }),
            });
            if (res.ok) {
              await res.json();
              // DM 채널로 이동은 AppShell에서 처리 예정
            }
          }}
        />

        <div className="h-5 px-4">
          {typingText && (
            <span className="text-xs text-zinc-500">{typingText}</span>
          )}
        </div>

        <ChatInput onSend={sendMessage} onTyping={emitTyping} disabled={!channelId} classId={classId} />
      </div>

      {/* 스레드 패널 (우측 사이드) */}
      {threadMessage && (
        <ThreadPanel
          parentMessage={threadMessage}
          onClose={() => setThreadMessage(null)}
        />
      )}
    </div>
  );
}
