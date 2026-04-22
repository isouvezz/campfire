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
  onLeave: () => void;
}

export function VoiceRoom({ token, serverUrl, onLeave }: VoiceRoomProps) {
  return (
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
  );
}
