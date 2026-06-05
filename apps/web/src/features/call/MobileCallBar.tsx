'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocalParticipant, useTracks, VideoTrack } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { Mic, MicOff, Video as VideoIcon, VideoOff, Maximize2, PhoneOff, Volume2 } from 'lucide-react';
import { formatCallDuration } from './format-call-duration';

interface MobileCallBarProps {
  channelName: string;
  variant: 'voice' | 'video';
  onLeave: () => void;
  onExpand: () => void;
}

/**
 * 모바일 통화 중 채팅 화면의 상단 고정 통화 바. ChatPanel 헤더 아래 `#mobile-callbar-slot`로 portal.
 * 반드시 <LiveKitRoom> 하위에서 렌더(포털은 DOM만 이동, room context 유지).
 */
export function MobileCallBar({ channelName, variant, onLeave, onExpand }: MobileCallBarProps) {
  const { localParticipant } = useLocalParticipant();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    setSlot(document.getElementById('mobile-callbar-slot'));
  });

  useEffect(() => {
    const startMs = localParticipant.joinedAt?.getTime() ?? Date.now();
    const tick = () => setElapsed(Math.floor((Date.now() - startMs) / 1000));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [localParticipant]);

  const isMicOn = localParticipant.isMicrophoneEnabled;
  const isCamOn = localParticipant.isCameraEnabled;

  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: false }], { onlySubscribed: false });
  const selfCam = tracks.find((t) => t.participant.isLocal);

  if (!slot) return null;

  return createPortal(
    <div className="flex items-center gap-2 border-b border-[#202225] bg-[#1f2023] px-3 py-2">
      <button
        type="button"
        onClick={onExpand}
        aria-label="통화 확장"
        className="relative h-9 w-14 shrink-0 overflow-hidden rounded-md border border-zinc-700 bg-black"
      >
        {isCamOn && selfCam?.publication ? (
          <VideoTrack trackRef={selfCam} className="h-full w-full object-cover -scale-x-100" />
        ) : (
          <span className="flex h-full w-full items-center justify-center text-[10px] text-zinc-500">카메라 끔</span>
        )}
      </button>
      <button type="button" onClick={onExpand} className="flex min-w-0 flex-1 flex-col items-start text-left">
        <span className="flex items-center gap-1 truncate text-[13px] font-medium text-white">
          {variant === 'voice' ? <Volume2 size={13} className="shrink-0 text-orange-400" /> : <VideoIcon size={13} className="shrink-0 text-orange-400" />}
          <span className="truncate">{channelName}</span>
        </span>
        <span className="text-[11px] tabular-nums text-zinc-400">{formatCallDuration(elapsed)}</span>
      </button>
      <button
        type="button"
        onClick={() => { void localParticipant.setMicrophoneEnabled(!isMicOn); }}
        aria-label={isMicOn ? '마이크 끄기' : '마이크 켜기'}
        className={`flex h-9 w-9 items-center justify-center rounded-full ${isMicOn ? 'bg-zinc-700 text-white' : 'bg-red-600/80 text-white'}`}
      >
        {isMicOn ? <Mic size={16} /> : <MicOff size={16} />}
      </button>
      <button
        type="button"
        onClick={() => { void localParticipant.setCameraEnabled(!isCamOn); }}
        aria-label={isCamOn ? '카메라 끄기' : '카메라 켜기'}
        className={`flex h-9 w-9 items-center justify-center rounded-full ${isCamOn ? 'bg-zinc-700 text-white' : 'bg-zinc-700/50 text-zinc-400'}`}
      >
        {isCamOn ? <VideoIcon size={16} /> : <VideoOff size={16} />}
      </button>
      <button
        type="button"
        onClick={onExpand}
        aria-label="통화 확장"
        className="flex h-9 w-9 items-center justify-center rounded-full bg-zinc-700/50 text-zinc-300"
      >
        <Maximize2 size={15} />
      </button>
      <button
        type="button"
        onClick={onLeave}
        aria-label="통화 나가기"
        className="flex h-9 w-9 items-center justify-center rounded-full bg-red-600 text-white"
      >
        <PhoneOff size={16} />
      </button>
    </div>,
    slot,
  );
}
