'use client';

import { VideoRoom } from './VideoRoom';
import { Video } from 'lucide-react';

interface VideoPanelProps {
  classId: string | null;
  connection: { token: string; livekitUrl: string; roomName: string } | null;
  isConnecting: boolean;
  error: string | null;
  isActiveTab: boolean;
  onConnect: (classId: string) => void;
  onDisconnect: () => void;
  onSwitchToVideoTab: () => void;
}

export function VideoPanel({ classId, connection, isConnecting, error, isActiveTab, onConnect, onDisconnect, onSwitchToVideoTab }: VideoPanelProps) {
  if (!classId) {
    if (!isActiveTab) return null;
    return (
      <div className="flex h-full items-center justify-center text-zinc-500">
        클래스를 선택하세요
      </div>
    );
  }

  // 연결됨 — 단일 LiveKitRoom, mode로 전체화면/PiP 전환
  if (connection) {
    return (
      <VideoRoom
        token={connection.token}
        serverUrl={connection.livekitUrl}
        mode={isActiveTab ? 'full' : 'pip'}
        onDisconnect={onDisconnect}
        onToggleMode={onSwitchToVideoTab}
      />
    );
  }

  // 미연결 — 화상 탭에서만 참여 버튼 표시
  if (!isActiveTab) return null;

  return (
    <div className="flex h-full flex-col items-center justify-center gap-4">
      <Video size={48} className="text-zinc-600" />
      <p className="text-zinc-400">전체 강의실 화상 세션에 참여하시겠습니까?</p>
      <p className="text-xs text-zinc-600">조별 활동은 사이드바의 음성 채널을 이용하세요</p>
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
