'use client';

import {
  LiveKitRoom,
  GridLayout,
  ParticipantTile,
  RoomAudioRenderer,
  ControlBar,
  useTracks,
} from '@livekit/components-react';
import { Track } from 'livekit-client';
import '@livekit/components-styles';

interface VoiceRoomProps {
  token: string;
  serverUrl: string;
  onLeave: () => void;
}

function VoiceParticipants() {
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.Microphone, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );

  return (
    <div className="flex-1 overflow-auto p-2">
      <GridLayout tracks={tracks} className="h-full">
        <ParticipantTile />
      </GridLayout>
    </div>
  );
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
      className="flex h-full flex-col"
    >
      <VoiceParticipants />
      <ControlBar variation="minimal" controls={{ camera: false, screenShare: false }} />
      <RoomAudioRenderer />
    </LiveKitRoom>
  );
}
