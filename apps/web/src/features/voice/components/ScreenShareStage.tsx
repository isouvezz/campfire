'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Track } from 'livekit-client';
import { ParticipantTile, useTracks } from '@livekit/components-react';
import { Maximize2 } from 'lucide-react';
import { pickFocusedScreenShare } from './_lib';

/** 화면공유 더블클릭 시 video(없으면 컨테이너)를 브라우저 fullscreen으로 — 강의룸과 동일 방식. */
async function toggleScreenShareFullscreen(container: HTMLElement | null): Promise<void> {
  if (!container) return;
  try {
    if (document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    const target = container.querySelector('video') ?? container;
    if (target.requestFullscreen) await target.requestFullscreen();
  } catch (err) {
    console.warn('[fullscreen] toggle failed', err);
  }
}

/**
 * 화면 공유 스테이지 — 메인(채팅) 영역의 #vc-share-slot으로 portal 렌더.
 * - 공유 1개 이상이면 가장 최근(또는 사용자가 고른) 공유를 크게, 여러 개면 하단 썸네일 스트립.
 * - 큰 화면 더블클릭/버튼 → 브라우저 전체화면(강의룸 일관).
 * - 공유 수 변화 시 voice-screenshare-changed 이벤트로 AppShell에 분할 on/off 신호.
 */
export function ScreenShareStage() {
  const shareTracks = useTracks(
    [{ source: Track.Source.ScreenShare, withPlaceholder: false }],
    { onlySubscribed: true },
  );
  const sids = shareTracks.map((t) => t.publication?.trackSid ?? t.participant.identity);
  const sidKey = sids.join(',');

  const [focused, setFocused] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  // portal 대상 슬롯은 AppShell이 그린다. 마운트/공유 변화 시 조회.
  useEffect(() => {
    setSlot(document.getElementById('vc-share-slot'));
  }, [sidKey]);

  // 공유 수 변화를 AppShell에 알림(분할 레이아웃 on/off).
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('voice-screenshare-changed', { detail: { count: sids.length } }));
  }, [sidKey]);

  // 포커스 대상 자동 결정(최근 공유 우선, 사용자가 고른 화면은 유지).
  const focusedSid = pickFocusedScreenShare(sids, focused);
  useEffect(() => {
    if (focusedSid !== focused) setFocused(focusedSid);
  }, [focusedSid, focused]);

  if (!slot || shareTracks.length === 0) return null;

  const focusedTrack = shareTracks.find(
    (t) => (t.publication?.trackSid ?? t.participant.identity) === focusedSid,
  ) ?? shareTracks[shareTracks.length - 1]!;

  return createPortal(
    <div className="flex h-full flex-col bg-[#1a1b1e]">
      {/* 큰 화면 */}
      <div
        ref={stageRef}
        className="group/stage relative min-h-0 flex-1 cursor-pointer"
        onDoubleClick={() => void toggleScreenShareFullscreen(stageRef.current)}
        title="더블클릭하여 전체화면 (ESC로 해제)"
      >
        <ParticipantTile trackRef={focusedTrack} className="!h-full !w-full" />
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); void toggleScreenShareFullscreen(stageRef.current); }}
          className="absolute right-2 top-2 rounded-md bg-black/50 p-1.5 text-white opacity-0 transition-opacity hover:bg-black/70 group-hover/stage:opacity-100"
          title="전체화면"
          aria-label="전체화면"
        >
          <Maximize2 size={16} />
        </button>
        <div className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/55 px-2 py-1 text-xs text-white">
          {(focusedTrack.participant.name || focusedTrack.participant.identity)}님의 화면
        </div>
      </div>
      {/* 썸네일 스트립 — 공유 2개 이상일 때만 */}
      {shareTracks.length > 1 && (
        <div className="flex shrink-0 gap-2 overflow-x-auto border-t border-[#202225] p-2">
          {shareTracks.map((tr, i) => {
            const sid = tr.publication?.trackSid ?? tr.participant.identity;
            const isFocused = sid === focusedSid;
            return (
              <button
                key={`${sid}-${i}`}
                type="button"
                onClick={() => setFocused(sid)}
                className={`relative aspect-video h-16 shrink-0 overflow-hidden rounded-md transition-shadow ${isFocused ? 'ring-2 ring-green-500' : 'opacity-70 hover:opacity-100'}`}
                title={tr.participant.name || tr.participant.identity}
              >
                <ParticipantTile trackRef={tr} className="!h-full !w-full" />
                <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-black/55 px-1 py-0.5 text-[10px] text-white">
                  {tr.participant.name || tr.participant.identity}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>,
    slot,
  );
}
