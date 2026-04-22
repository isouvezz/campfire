'use client';

import { useState, useRef, useCallback } from 'react';
import { Maximize2, X, Mic, MicOff, Video, VideoOff } from 'lucide-react';
import {
  LiveKitRoom,
  useLocalParticipant,
  useParticipants,
  VideoTrack,
} from '@livekit/components-react';
import { Track } from 'livekit-client';
import '@livekit/components-styles';

interface VideoPiPProps {
  token: string;
  serverUrl: string;
  onMaximize: () => void;
  onClose: () => void;
}

function PiPControls({ onMaximize, onClose }: { onMaximize: () => void; onClose: () => void }) {
  const { localParticipant } = useLocalParticipant();
  const isMuted = !localParticipant.isMicrophoneEnabled;
  const isCamOff = !localParticipant.isCameraEnabled;

  return (
    <div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex gap-1 rounded-full bg-black/70 px-2 py-1">
      <button
        onClick={() => localParticipant.setMicrophoneEnabled(!localParticipant.isMicrophoneEnabled)}
        className={`rounded-full p-1.5 ${isMuted ? 'bg-red-600 text-white' : 'text-white/80 hover:text-white'}`}
      >
        {isMuted ? <MicOff size={12} /> : <Mic size={12} />}
      </button>
      <button
        onClick={() => localParticipant.setCameraEnabled(!localParticipant.isCameraEnabled)}
        className={`rounded-full p-1.5 ${isCamOff ? 'text-white/40' : 'text-white/80 hover:text-white'}`}
      >
        {isCamOff ? <VideoOff size={12} /> : <Video size={12} />}
      </button>
      <button onClick={onMaximize} className="rounded-full p-1.5 text-white/80 hover:text-white" title="전체화면">
        <Maximize2 size={12} />
      </button>
      <button onClick={onClose} className="rounded-full p-1.5 text-red-400 hover:text-red-300" title="퇴장">
        <X size={12} />
      </button>
    </div>
  );
}

function PiPContent({ onMaximize, onClose }: { onMaximize: () => void; onClose: () => void }) {
  const participants = useParticipants();
  // 발표자 또는 첫 번째 원격 참여자의 비디오를 표시
  const remoteParticipant = participants.find((p) => !p.isLocal) ?? participants[0];
  const videoTrack = remoteParticipant?.getTrackPublication(Track.Source.Camera)?.track;

  return (
    <div className="relative h-full w-full overflow-hidden rounded-lg bg-zinc-900">
      {videoTrack ? (
        <VideoTrack trackRef={{ participant: remoteParticipant!, source: Track.Source.Camera, publication: remoteParticipant!.getTrackPublication(Track.Source.Camera)! }} className="h-full w-full object-cover" />
      ) : (
        <div className="flex h-full items-center justify-center text-xs text-zinc-500">
          카메라 꺼짐
        </div>
      )}

      {/* 참여자 수 */}
      <div className="absolute left-2 top-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5">
        <div className="h-1.5 w-1.5 rounded-full bg-green-500" />
        <span className="text-[10px] text-white">{participants.length}명</span>
      </div>

      <PiPControls onMaximize={onMaximize} onClose={onClose} />
    </div>
  );
}

export function VideoPiP({ token, serverUrl, onMaximize, onClose }: VideoPiPProps) {
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    setIsDragging(true);
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: position.x, origY: position.y };
  }, [position]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isDragging || !dragRef.current) return;
    setPosition({
      x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
      y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
    });
  }, [isDragging]);

  const handleMouseUp = useCallback(() => {
    setIsDragging(false);
    dragRef.current = null;
  }, []);

  return (
    <LiveKitRoom token={token} serverUrl={serverUrl} connect={true} onDisconnected={onClose}>
      <div
        className="fixed z-[90] cursor-move shadow-2xl"
        style={{
          bottom: `${16 - position.y}px`,
          right: `${16 - position.x}px`,
          width: 320,
          height: 200,
        }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        <PiPContent onMaximize={onMaximize} onClose={onClose} />
      </div>
    </LiveKitRoom>
  );
}
