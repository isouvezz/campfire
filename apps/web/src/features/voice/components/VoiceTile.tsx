'use client';
import { useState } from 'react';
import { Track, RemoteParticipant } from 'livekit-client';
import type { Participant } from 'livekit-client';
import { VideoTrack, useTracks } from '@livekit/components-react';
import { MicOff, MoreVertical, SignalLow } from 'lucide-react';
import { AvatarWithStatus } from '@/components/ui/AvatarWithStatus';
import { clampVolume, connectionQualityTone } from './_lib';

export function VoiceTile({ participant }: { participant: Participant }) {
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: false }], { onlySubscribed: false });
  const cam = tracks.find((t) => t.participant.identity === participant.identity);
  const hasVideo = !!cam?.publication && !cam.publication.isMuted;

  const isSpeaking = participant.isSpeaking;
  const isMuted = !participant.isMicrophoneEnabled;
  const qualityTone = connectionQualityTone(participant.connectionQuality);
  const name = participant.name || participant.identity;

  const isRemote = participant instanceof RemoteParticipant;
  const [menuOpen, setMenuOpen] = useState(false);
  const [volume, setVolume] = useState(1);

  function changeVolume(v: number) {
    const vol = clampVolume(v);
    setVolume(vol);
    if (participant instanceof RemoteParticipant) participant.setVolume(vol);
  }

  return (
    <div className={`group/vtile relative aspect-video w-full overflow-hidden rounded-lg bg-[#1a1b1e] ring-2 transition-colors ${isSpeaking ? 'ring-green-400' : 'ring-transparent'}`}>
      {hasVideo && cam ? (
        <VideoTrack trackRef={cam} className="!h-full !w-full object-cover" />
      ) : (
        <div className="flex h-full w-full items-center justify-center">
          <AvatarWithStatus userId={participant.identity} name={name} size="lg" showStatus={false} />
        </div>
      )}
      <div className="absolute bottom-1 left-1 flex max-w-[calc(100%-0.5rem)] items-center gap-1 rounded bg-black/55 px-1.5 py-0.5">
        {isMuted && <MicOff size={12} className="shrink-0 text-red-400" />}
        <span className="truncate text-[11px] text-white">{name}</span>
      </div>
      {(qualityTone === 'warn' || qualityTone === 'bad') && (
        <div className={`absolute top-1 ${isRemote ? 'right-7' : 'right-1'} rounded bg-black/55 p-0.5`} title="연결 상태 불안정">
          <SignalLow size={14} className={qualityTone === 'bad' ? 'text-red-400' : 'text-yellow-400'} />
        </div>
      )}
      {isRemote && (
        <div className="absolute right-1 top-1 opacity-0 transition-opacity group-hover/vtile:opacity-100">
          <button onClick={() => setMenuOpen((v) => !v)} className="rounded bg-black/55 p-0.5 text-white" aria-label="참가자 옵션">
            <MoreVertical size={14} />
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 top-6 z-50 w-44 rounded-lg border border-control bg-hover p-2 shadow-xl">
                <div className="mb-1 text-[10px] uppercase tracking-wider text-subtle-foreground">볼륨</div>
                <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => changeVolume(Number(e.target.value))} className="w-full" />
                <button onClick={() => changeVolume(volume === 0 ? 1 : 0)} className="mt-1 w-full rounded px-2 py-1 text-left text-xs text-hover-foreground hover:bg-control">
                  {volume === 0 ? '음소거 해제' : '음소거'}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
