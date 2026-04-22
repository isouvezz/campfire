'use client';

import { useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { MessageList } from './MessageList';
import { ChatInput } from './ChatInput';
import { useMessages } from '../hooks/useMessages';
import { useTypingIndicator } from '../hooks/useTypingIndicator';
import type { Socket } from 'socket.io-client';

interface ChatPanelProps {
  channelId: string | null;
  channelName: string | null;
  socket: Socket | null;
  onMarkAsRead?: (channelId: string, messageId: string) => void;
}

export function ChatPanel({ channelId, channelName, socket, onMarkAsRead }: ChatPanelProps) {
  const { data: session } = useSession();
  const { messages, isLoading, sendMessage, editMessage, deleteMessage } = useMessages(channelId, socket);
  const { typingText, emitTyping } = useTypingIndicator(channelId, socket);

  const userId = session?.user?.id ?? '';
  const userRole = session?.user?.role ?? '';

  // 최신 메시지가 있으면 읽음 처리
  useEffect(() => {
    if (channelId && messages.length > 0 && onMarkAsRead) {
      const latest = messages[0];
      if (latest && !latest.id.startsWith('temp-')) {
        onMarkAsRead(channelId, latest.id);
      }
    }
  }, [channelId, messages, onMarkAsRead]);

  return (
    <div className="flex h-full flex-col">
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
      />

      {/* 타이핑 인디케이터 */}
      <div className="h-5 px-4">
        {typingText && (
          <span className="text-xs text-zinc-500">{typingText}</span>
        )}
      </div>

      <ChatInput onSend={sendMessage} onTyping={emitTyping} disabled={!channelId} />
    </div>
  );
}
