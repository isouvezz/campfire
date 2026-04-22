'use client';

import { VideoRoom } from './VideoRoom';
import { Video } from 'lucide-react';

interface LiveKitConnection {
  token: string;
  livekitUrl: string;
  roomName: string;
}

interface VideoPanelProps {
  classId: string | null;
  connection: LiveKitConnection | null;
  isConnecting: boolean;
  error: string | null;
  onConnect: (classId: string) => void;
  onDisconnect: () => void;
}

export function VideoPanel({ classId, connection, isConnecting, error, onConnect, onDisconnect }: VideoPanelProps) {
  if (!classId) {
    return (
      <div className="flex h-full items-center justify-center text-zinc-500">
        클래스를 선택하세요
      </div>
    );
  }

  if (connection) {
    return (
      <VideoRoom
        token={connection.token}
        serverUrl={connection.livekitUrl}
        onDisconnect={onDisconnect}
      />
    );
  }

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <Video size={48} className="text-zinc-600" />
      <p className="text-zinc-400">화상 세션에 참여하시겠습니까?</p>

      {error && <p className="text-sm text-red-400">{error}</p>}

      <button
        onClick={() => onConnect(classId)}
        disabled={isConnecting}
        className="rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isConnecting ? '연결 중...' : '화상 참여'}
      </button>
    </div>
  );
}
