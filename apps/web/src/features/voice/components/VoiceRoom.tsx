'use client';

import {
  LiveKitRoom,
  VideoConference,
  RoomAudioRenderer,
} from '@livekit/components-react';
import '@livekit/components-styles';

interface VoiceRoomProps {
  token: string;
  serverUrl: string;
  channelName: string;
  onLeave: () => void;
}

export function VoiceRoom({ token, serverUrl, channelName, onLeave }: VoiceRoomProps) {
  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect={true}
      onDisconnected={onLeave}
      data-lk-theme="default"
      audio={true}
      video={true}
      className="h-full"
    >
      {/* 채널 헤더 */}
      <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900 px-4 py-2">
        <div className="flex items-center gap-2">
          <div className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
          <span className="text-sm font-medium text-green-400">🔊 {channelName}</span>
        </div>
        <button
          onClick={onLeave}
          className="rounded bg-red-600 px-3 py-1 text-xs font-medium text-white hover:bg-red-500"
        >
          퇴장
        </button>
      </div>

      {/* 참여자 비디오 그리드 — LiveKit VideoConference가 모든 참여자를 자동 렌더링 */}
      <div className="flex-1">
        <VideoConference />
      </div>

      <RoomAudioRenderer />
    </LiveKitRoom>
  );
}
