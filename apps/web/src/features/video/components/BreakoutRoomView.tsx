'use client';

import { useEffect, useState } from 'react';
import { LiveKitRoom, VideoConference, RoomAudioRenderer } from '@livekit/components-react';
import { Hand, ArrowLeft } from 'lucide-react';
import '@livekit/components-styles';

interface BreakoutRoomViewProps {
  roomName: string;
  token: string;
  serverUrl: string;
  broadcastMessage: string | null;
  timerEndsAt: number | null;
  onLeave: () => void;
  onRequestHelp: () => void;
}

export function BreakoutRoomView({ roomName, token, serverUrl, broadcastMessage, timerEndsAt, onLeave, onRequestHelp }: BreakoutRoomViewProps) {
  return (
    <div className="flex h-full flex-col bg-zinc-950">
      {/* 헤더 */}
      <div className="flex items-center justify-between border-b border-border bg-surface-panel px-4 py-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-orange-400">{roomName}</span>
          {timerEndsAt && <TimerDisplay endsAt={timerEndsAt} />}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={onRequestHelp}
            className="flex items-center gap-1 rounded-lg border border-yellow-600/30 px-3 py-1 text-xs text-yellow-400 hover:bg-yellow-600/10"
          >
            <Hand size={14} />
            <span>도움 요청</span>
          </button>
          <button
            onClick={onLeave}
            className="flex items-center gap-1 rounded-lg bg-control px-3 py-1 text-xs text-hover-foreground hover:bg-control-strong"
          >
            <ArrowLeft size={14} />
            <span>메인으로 돌아가기</span>
          </button>
        </div>
      </div>

      {/* 공지 배너 */}
      {broadcastMessage && (
        <div className="bg-orange-600/90 px-4 py-2 text-center text-sm font-medium text-white">
          {broadcastMessage}
        </div>
      )}

      {/* LiveKit */}
      <div className="flex-1">
        <LiveKitRoom
          token={token}
          serverUrl={serverUrl}
          connect={true}
          onDisconnected={onLeave}
          data-lk-theme="default"
          audio={true}
          video={false}
          className="h-full"
        >
          <VideoConference />
          <RoomAudioRenderer />
        </LiveKitRoom>
      </div>
    </div>
  );
}

function TimerDisplay({ endsAt }: { endsAt: number }) {
  const [remaining, setRemaining] = useState(Math.max(0, endsAt - Date.now()));

  useEffect(() => {
    const interval = setInterval(() => {
      setRemaining(Math.max(0, endsAt - Date.now()));
    }, 1000);
    return () => clearInterval(interval);
  }, [endsAt]);

  const mins = Math.floor(remaining / 60000);
  const secs = Math.floor((remaining % 60000) / 1000);

  return (
    <span className={`rounded px-2 py-0.5 text-xs font-mono ${remaining < 60000 ? 'bg-red-600/20 text-red-400' : 'bg-control text-muted-foreground'}`}>
      {mins}:{secs.toString().padStart(2, '0')}
    </span>
  );
}
