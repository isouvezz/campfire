'use client';

import { useLiveKit } from '../hooks/useLiveKit';
import { VideoRoom } from './VideoRoom';
import { Video } from 'lucide-react';

interface VideoPanelProps {
  classId: string | null;
}

export function VideoPanel({ classId }: VideoPanelProps) {
  const { connection, isConnecting, error, connect, disconnect } = useLiveKit();

  if (!classId) {
    return (
      <div className="flex h-full items-center justify-center text-zinc-500">
        클래스를 선택하세요
      </div>
    );
  }

  // 연결되어 있으면 화상 룸 표시
  if (connection) {
    return (
      <VideoRoom
        token={connection.token}
        serverUrl={connection.livekitUrl}
        onDisconnect={disconnect}
      />
    );
  }

  // 미연결 상태 — 참여 버튼
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <Video size={48} className="text-zinc-600" />
      <p className="text-zinc-400">화상 세션에 참여하시겠습니까?</p>

      {error && <p className="text-sm text-red-400">{error}</p>}

      <button
        onClick={() => connect(classId)}
        disabled={isConnecting}
        className="rounded-lg bg-orange-600 px-6 py-2.5 text-sm font-medium text-white hover:bg-orange-500 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {isConnecting ? '연결 중...' : '화상 참여'}
      </button>
    </div>
  );
}
