'use client';

import {
  LiveKitRoom,
  VideoConference,
  useLocalParticipant,
  useParticipants,
} from '@livekit/components-react';
import { Maximize2, X, Mic, MicOff, Video as VideoIcon, VideoOff } from 'lucide-react';
import '@livekit/components-styles';

interface VideoRoomProps {
  token: string;
  serverUrl: string;
  mode: 'full' | 'pip' | 'hidden';
  onDisconnect: () => void;
  onToggleMode?: () => void;
}

function PiPView({ onMaximize, onClose }: { onMaximize: () => void; onClose: () => void }) {
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants();
  const isMuted = !localParticipant.isMicrophoneEnabled;
  const isCamOff = !localParticipant.isCameraEnabled;

  return (
    <div className="fixed bottom-4 right-4 z-[90] w-80 overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
      {/* 미니 비디오 영역 */}
      <div className="relative h-48 bg-zinc-800">
        <div className="flex h-full items-center justify-center text-zinc-500">
          <div className="text-center">
            <div className="text-2xl">📹</div>
            <div className="mt-1 text-xs">{participants.length}명 참여 중</div>
          </div>
        </div>

        {/* 상단 정보 */}
        <div className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5">
          <div className="h-1.5 w-1.5 animate-pulse rounded-full bg-green-500" />
          <span className="text-[10px] text-white">화상 연결됨</span>
        </div>
      </div>

      {/* 컨트롤 */}
      <div className="flex items-center justify-between px-3 py-2">
        <div className="text-xs text-zinc-400">{participants.length}명</div>
        <div className="flex gap-1">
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
            {isCamOff ? <VideoOff size={14} /> : <VideoIcon size={14} />}
          </button>
          <button onClick={onMaximize} className="rounded bg-zinc-700 p-1.5 text-zinc-300 hover:bg-zinc-600" title="전체화면">
            <Maximize2 size={14} />
          </button>
          <button onClick={onClose} className="rounded bg-red-600 p-1.5 text-white hover:bg-red-500" title="퇴장">
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

export function VideoRoom({ token, serverUrl, mode, onDisconnect, onToggleMode }: VideoRoomProps) {
  return (
    <LiveKitRoom
      token={token}
      serverUrl={serverUrl}
      connect={true}
      onDisconnected={onDisconnect}
      data-lk-theme="default"
      className={mode === 'full' ? 'h-full' : ''}
      style={mode === 'hidden' ? { display: 'none' } : undefined}
    >
      {mode === 'full' && <VideoConference />}
      {mode === 'pip' && (
        <PiPView
          onMaximize={() => onToggleMode?.()}
          onClose={onDisconnect}
        />
      )}
    </LiveKitRoom>
  );
}
