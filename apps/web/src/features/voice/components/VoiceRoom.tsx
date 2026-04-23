'use client';

import { useEffect } from 'react';
import {
  LiveKitRoom,
  GridLayout,
  ParticipantTile,
  RoomAudioRenderer,
  ControlBar,
  useTracks,
  useParticipants,
} from '@livekit/components-react';
import { Track } from 'livekit-client';
import '@livekit/components-styles';

export interface VoiceParticipantState {
  identity: string;
  isMicrophoneEnabled: boolean;
  isSpeaking: boolean;
}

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
      { source: Track.Source.ScreenShare, withPlaceholder: false },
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

/** LiveKit 참여자 오디오 상태를 window event로 브로드캐스트 */
function ParticipantStateMonitor() {
  const participants = useParticipants();

  const stateKey = participants.map((p) => `${p.identity}:${p.isMicrophoneEnabled}:${p.isSpeaking}`).join('|');

  useEffect(() => {
    const states: VoiceParticipantState[] = participants.map((p) => ({
      identity: p.identity,
      isMicrophoneEnabled: p.isMicrophoneEnabled,
      isSpeaking: p.isSpeaking,
    }));

    window.dispatchEvent(
      new CustomEvent('voice-participant-states', { detail: states }),
    );
  }, [stateKey]);

  return null;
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
      <ControlBar
        controls={{
          microphone: true,
          camera: true,
          screenShare: true,
          leave: false,
        }}
      />
      <RoomAudioRenderer />
      <ParticipantStateMonitor />
    </LiveKitRoom>
  );
}
