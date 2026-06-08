'use client';

import { useCallback, useEffect, useRef } from 'react';
import { useTracks } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { PictureInPicture2 } from 'lucide-react';
import { safeLocalStorage } from '@/lib/storage';
import { isDocumentPiPSupported, openDocumentPiP, closeDocumentPiP } from '../lib/document-pip';

/** 스파이크 게이트 — 운영 실사용자 영향 없이 검증하기 위해 플래그(localStorage)가 있을 때만 활성.
 *  테스트: 콘솔에서 localStorage.setItem('campfire:docpip-spike','1') 후 새로고침. */
function spikeEnabled(): boolean {
  return safeLocalStorage.getItem('campfire:docpip-spike') === '1';
}

/**
 * Document PiP 스파이크 (TASK-6190) — LiveKitRoom 내부에 마운트.
 *
 * - 탭 전환 시 mediaSession 'enterpictureinpicture' 액션을 브라우저가 자동 호출 → Document PiP 자동 노출(구글밋 방식).
 * - 수동 검증용 작은 버튼도 제공(지원 브라우저만).
 * - 표시 트랙(스파이크): 화면공유 > 원격 카메라 > 본인 카메라 순 1개.
 * - 복귀: PiP의 '돌아가기' 버튼 → window.focus()로 캠프파이어 탭 복귀.
 */
export function VideoDocPiP({ showButton = true }: { showButton?: boolean }) {
  const tracks = useTracks(
    [
      { source: Track.Source.ScreenShare, withPlaceholder: false },
      { source: Track.Source.Camera, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );

  // 표시 후보 트랙: 화면공유 → 원격 카메라 → 본인 카메라.
  const pick =
    tracks.find((t) => t.source === Track.Source.ScreenShare) ??
    tracks.find((t) => t.source === Track.Source.Camera && !t.participant.isLocal) ??
    tracks.find((t) => t.source === Track.Source.Camera);
  const label = pick ? (pick.participant.name || pick.participant.identity || '캠프파이어') : '캠프파이어';

  // 자동 핸들러가 발화 시점의 최신 트랙을 쓰도록 ref로 보관.
  const trackRef = useRef<MediaStreamTrack | null>(null);
  trackRef.current = pick?.publication?.track?.mediaStreamTrack ?? null;
  const labelRef = useRef(label);
  labelRef.current = label;

  const enter = useCallback(() => {
    void openDocumentPiP({
      track: trackRef.current,
      label: labelRef.current,
      onReturn: () => { try { window.focus(); } catch { /* noop */ } },
    });
  }, []);

  useEffect(() => {
    if (!spikeEnabled() || !isDocumentPiPSupported() || typeof navigator === 'undefined' || !navigator.mediaSession) return;
    // 'enterpictureinpicture'는 표준 MediaSessionAction이나 TS lib 타입에 없어 캐스팅.
    const set = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession) as (
      action: string,
      handler: (() => void) | null,
    ) => void;
    set('enterpictureinpicture', enter);
    return () => {
      try { set('enterpictureinpicture', null); } catch { /* noop */ }
      closeDocumentPiP();
    };
  }, [enter]);

  if (!spikeEnabled() || !isDocumentPiPSupported() || !showButton) return null;

  return (
    <button
      type="button"
      onClick={enter}
      className="fixed bottom-3 left-3 z-[60] flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-xs font-medium text-white hover:bg-black/75"
      title="PiP 테스트 (탭 전환 시 자동)"
      aria-label="PiP 테스트"
    >
      <PictureInPicture2 size={14} />
      PiP 테스트
    </button>
  );
}
