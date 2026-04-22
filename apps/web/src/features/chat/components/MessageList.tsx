'use client';

import type { MessageDto } from '@campfire/shared';

interface MessageListProps {
  messages: MessageDto[];
  isLoading: boolean;
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}

export function MessageList({ messages, isLoading }: MessageListProps) {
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
      {messages.map((msg) => {
        const isOptimistic = msg.id.startsWith('temp-');
        return (
          <div
            key={msg.id}
            className={`group py-1 hover:bg-zinc-800/50 ${isOptimistic ? 'opacity-50' : ''}`}
          >
            <div className="flex items-baseline gap-2">
              <span className="text-sm font-medium text-orange-400">
                {msg.userName || '나'}
              </span>
              <span className="text-[10px] text-zinc-600">
                {formatTime(msg.createdAt)}
              </span>
            </div>
            <p className="text-sm text-zinc-300">{msg.content}</p>
          </div>
        );
      })}
    </div>
  );
}
