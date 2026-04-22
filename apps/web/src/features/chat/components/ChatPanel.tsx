'use client';

import { MessageList } from './MessageList';
import { ChatInput } from './ChatInput';
import { useMessages } from '../hooks/useMessages';

interface ChatPanelProps {
  channelId: string | null;
  channelName: string | null;
}

export function ChatPanel({ channelId, channelName }: ChatPanelProps) {
  const { messages, isLoading, sendMessage } = useMessages(channelId);

  return (
    <div className="flex h-full flex-col">
      {/* 채널 헤더 */}
      <div className="flex items-center border-b border-zinc-800 px-4 py-2">
        <span className="text-sm font-medium text-zinc-300">
          {channelName ? `# ${channelName}` : '채널을 선택하세요'}
        </span>
      </div>

      <MessageList messages={messages} isLoading={isLoading} />
      <ChatInput onSend={sendMessage} disabled={!channelId} />
    </div>
  );
}
