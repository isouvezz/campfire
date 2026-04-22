'use client';

import { PhoneOff, Mic, MicOff, Video, VideoOff } from 'lucide-react';
import {
  LiveKitRoom,
  useLocalParticipant,
  useParticipants,
  RoomAudioRenderer,
} from '@livekit/components-react';
import '@livekit/components-styles';

interface VoiceMiniPlayerProps {
  token: string;
  serverUrl: string;
  channelName: string;
  onLeave: () => void;
}

function MiniControls({ onLeave, channelName }: { onLeave: () => void; channelName: string }) {
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants();
  const isMuted = !localParticipant.isMicrophoneEnabled;
  const isCamOff = !localParticipant.isCameraEnabled;

  return (
    <div className="border-t border-zinc-800 bg-zinc-900 px-3 py-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="h-2 w-2 animate-pulse rounded-full bg-green-500" />
          <div>
            <div className="text-xs font-medium text-green-400">음성 연결됨</div>
            <div className="text-[10px] text-zinc-500">🔊 {channelName} · {participants.length}명</div>
          </div>
        </div>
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
      </div>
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
      audio={true}
    >
      <RoomAudioRenderer />
      <MiniControls onLeave={onLeave} channelName={channelName} />
    </LiveKitRoom>
  );
}
