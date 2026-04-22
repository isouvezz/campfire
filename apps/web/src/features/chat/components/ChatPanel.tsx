'use client';

import { useSession } from 'next-auth/react';
import { MessageList } from './MessageList';
import { ChatInput } from './ChatInput';
import { useMessages } from '../hooks/useMessages';
import type { Socket } from 'socket.io-client';

interface ChatPanelProps {
  channelId: string | null;
  channelName: string | null;
  socket: Socket | null;
}

export function ChatPanel({ channelId, channelName, socket }: ChatPanelProps) {
  const { data: session } = useSession();
  const { messages, isLoading, sendMessage, editMessage, deleteMessage } = useMessages(channelId, socket);

  const userId = session?.user?.id ?? '';
  const userRole = session?.user?.role ?? '';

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
      <ChatInput onSend={sendMessage} disabled={!channelId} />
    </div>
  );
}
