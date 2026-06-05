'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { Track } from 'livekit-client';
import { Mic, MicOff } from 'lucide-react';
import { VideoTrack, useTracks, useLocalParticipant, type TrackReference } from '@livekit/components-react';
import { pickFocusedScreenShare } from './_lib';

/**
 * VoicePiP 셸의 #vc-pip-slot에 portal되는 LiveKit 콘텐츠.
 * 컴팩트: 마이크 토글. 화면공유 활성: 포커스된 공유 영상.
 */
export function VoicePiPContent() {
  const pathname = usePathname();
  const { localParticipant } = useLocalParticipant();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  const shareTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }], { onlySubscribed: true });
  const sids = shareTracks.map((t) => t.publication?.trackSid ?? t.participant.identity);
  // PiP엔 공유 선택 UI가 없어 항상 최신 공유를 따른다(스테이지의 사용자 선택 focus와 의도적으로 분리).
  const focusedSid = pickFocusedScreenShare(sids, null);
  const focused = shareTracks.find((t) => (t.publication?.trackSid ?? t.participant.identity) === focusedSid) ?? null;

  // 슬롯은 VoicePiP 셸이 그린다. 컴팩트↔확장 전환 시 슬롯 노드가 교체되므로
  // pathname·focusedSid 변화와 share/grid 이벤트로 재취득한다(VoiceControlBar 패턴).
  useEffect(() => {
    const find = () => setSlot(document.getElementById('vc-pip-slot'));
    find();
    const t = setTimeout(find, 0);
    window.addEventListener('voice-screenshare-changed', find);
    window.addEventListener('vc-grid-slot-changed', find);
    return () => { clearTimeout(t); window.removeEventListener('voice-screenshare-changed', find); window.removeEventListener('vc-grid-slot-changed', find); };
  }, [pathname, focusedSid]);

  if (!slot) return null;
  const isMicOn = localParticipant.isMicrophoneEnabled;

  return createPortal(
    focused ? (
      <VideoTrack trackRef={focused as TrackReference} className="h-full w-full object-contain" />
    ) : (
      <button
        type="button"
        onClick={() => { void localParticipant.setMicrophoneEnabled(!isMicOn); }}
        aria-label={isMicOn ? '마이크 끄기' : '마이크 켜기'}
        title={isMicOn ? '마이크 끄기' : '마이크 켜기'}
        className={`flex h-9 w-9 items-center justify-center rounded-full ${isMicOn ? 'bg-zinc-700 text-white' : 'bg-red-600/80 text-white'}`}
      >
        {isMicOn ? <Mic size={14} /> : <MicOff size={14} />}
      </button>
    ),
    slot,
  );
}
