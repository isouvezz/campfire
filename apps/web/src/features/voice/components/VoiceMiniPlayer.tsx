'use client';

import { PhoneOff, Mic, MicOff, Video, VideoOff } from 'lucide-react';
import {
  LiveKitRoom,
  useLocalParticipant,
} from '@livekit/components-react';
import '@livekit/components-styles';

interface VoiceMiniPlayerProps {
  token: string;
  serverUrl: string;
  channelName: string;
  onLeave: () => void;
}

function MiniControls({ onLeave }: { onLeave: () => void }) {
  const { localParticipant } = useLocalParticipant();
  const isMuted = !localParticipant.isMicrophoneEnabled;
  const isCamOff = !localParticipant.isCameraEnabled;

  return (
    <div className="flex items-center gap-1">
      <button
        onClick={() => localParticipant.setMicrophoneEnabled(!localParticipant.isMicrophoneEnabled)}
        className={`rounded p-1.5 ${isMuted ? 'bg-red-600 text-white' : 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600'}`}
        title={isMuted ? '마이크 켜기' : '마이크 끄기'}
      >
        {isMuted ? <MicOff size={14} /> : <Mic size={14} />}
      </button>
      <button
        onClick={() => localParticipant.setCameraEnabled(!localParticipant.isCameraEnabled)}
        className={`rounded p-1.5 ${isCamOff ? 'bg-zinc-700 text-zinc-400' : 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600'}`}
        title={isCamOff ? '카메라 켜기' : '카메라 끄기'}
      >
        {isCamOff ? <VideoOff size={14} /> : <Video size={14} />}
      </button>
      <button
        onClick={onLeave}
        className="rounded bg-red-600 p-1.5 text-white hover:bg-red-500"
        title="퇴장"
      >
        <PhoneOff size={14} />
      </button>
    </div>
  );
}

export function VoiceMiniPlayer({ token, serverUrl, channelName, onLeave }: VoiceMiniPlayerProps) {
  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect={true}
      onDisconnected={onLeave}
      data-lk-theme="default"
    >
      <div className="border-t border-zinc-800 bg-zinc-900 px-3 py-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
            <span className="text-xs font-medium text-green-400">음성 연결됨</span>
          </div>
          <MiniControls onLeave={onLeave} />
        </div>
        <div className="mt-1 text-[11px] text-zinc-500">🔊 {channelName}</div>
      </div>
    </LiveKitRoom>
  );
}
