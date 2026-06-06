'use client';

import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { createPortal } from 'react-dom';
import { Track } from 'livekit-client';
import { VideoTrack, useTracks, type TrackReference } from '@livekit/components-react';
import { Maximize2, X, MonitorUp } from 'lucide-react';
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

interface ShareViewProps {
  /** 현재 사용자가 보고 있는 공유 sid. null이면 스테이지 숨김(채팅 풀). */
  viewingSid: string | null;
  /** 특정 공유를 보기 시작 */
  onSelect: (sid: string) => void;
  /** 스테이지 닫기(개인) */
  onClose: () => void;
  /** 사용자가 명시적으로 닫았는지 — 닫았으면 자동 재오픈 안 함 */
  userClosedRef: MutableRefObject<boolean>;
}

/**
 * 우측 패널의 "화면 공유 중" 목록 — 공유자 클릭 시 스테이지에 해당 화면을 표시.
 * 개인이 끄거나(스테이지 X) 다시 켤 수 있게 하는 진입점.
 */
export function ScreenShareSelector({ viewingSid, onSelect }: { viewingSid: string | null; onSelect: (sid: string) => void }) {
  const shareTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }], { onlySubscribed: true });
  if (shareTracks.length === 0) return null;
  return (
    <div className="shrink-0 border-b border-border-strong p-2">
      <div className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-subtle-foreground">화면 공유 중</div>
      <div className="flex flex-col gap-0.5">
        {shareTracks.map((tr) => {
          const sid = tr.publication?.trackSid ?? tr.participant.identity;
          const name = tr.participant.name || tr.participant.identity;
          const active = sid === viewingSid;
          return (
            <button
              key={sid}
              type="button"
              onClick={() => onSelect(sid)}
              className={`flex items-center gap-1.5 rounded px-2 py-1 text-left text-xs ${active ? 'bg-green-600/20 text-green-300' : 'text-hover-foreground hover:bg-zinc-700/50'}`}
            >
              <MonitorUp size={12} className="shrink-0" />
              <span className="truncate">{name}님의 화면</span>
              {active && <span className="ml-auto shrink-0 text-[9px] text-green-400">보는 중</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * 화면 공유 스테이지 — 메인(채팅) 영역의 #vc-share-slot으로 portal 렌더.
 * - 보고 있는 공유(viewingSid)만 크게. 여러 개면 하단 썸네일 스트립으로 빠르게 전환.
 * - 닫기(X)로 개인이 끌 수 있고, 우측 패널 목록(ScreenShareSelector)으로 다시 켠다.
 * - 새 공유 시작 시 (닫지 않았으면) 최신 공유 자동 표시.
 * - 실제로 스테이지가 보일 때만 voice-screenshare-changed(active:true) → AppShell 분할 on.
 */
export function ScreenShareStage({ viewingSid, onSelect, onClose, userClosedRef }: ShareViewProps) {
  const shareTracks = useTracks(
    [{ source: Track.Source.ScreenShare, withPlaceholder: false }],
    { onlySubscribed: true },
  );
  const sids = shareTracks.map((t) => t.publication?.trackSid ?? t.participant.identity);
  const sidKey = sids.join(',');
  const stageRef = useRef<HTMLDivElement>(null);
  const [slot, setSlot] = useState<HTMLElement | null>(null);

  // portal 대상 슬롯은 AppShell이 그린다. 마운트/공유 변화 시 조회.
  useEffect(() => {
    setSlot(document.getElementById('vc-share-slot'));
  }, [sidKey]);

  // 현재 유효하게 보고 있는 공유(목록에 존재할 때만).
  const viewing = viewingSid && sids.includes(viewingSid) ? viewingSid : null;

  // 자동 선택/정리: 공유 없으면 닫힘 플래그 리셋. 안 보고 있고(또는 보던 게 끝남) 사용자가 닫지 않았으면 최신 공유 자동 표시.
  useEffect(() => {
    if (sids.length === 0) { userClosedRef.current = false; return; }
    if (viewing) return;
    if (userClosedRef.current) return;
    const next = pickFocusedScreenShare(sids, viewingSid);
    if (next) onSelect(next);
  }, [sidKey, viewing, viewingSid, onSelect]);

  // 분할 on/off 신호 — 실제로 스테이지가 보일 때만 active.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('voice-screenshare-changed', { detail: { active: !!viewing } }));
  }, [viewing]);

  if (!slot || !viewing) return null;

  const focusedTrack = shareTracks.find(
    (t) => (t.publication?.trackSid ?? t.participant.identity) === viewing,
  )!;

  return createPortal(
    <div className="flex h-full flex-col bg-[#1a1b1e]">
      {/* 큰 화면 */}
      <div
        ref={stageRef}
        className="group/stage relative min-h-0 flex-1 cursor-pointer"
        onDoubleClick={() => void toggleScreenShareFullscreen(stageRef.current)}
        title="더블클릭하여 전체화면 (ESC로 해제)"
      >
        <VideoTrack trackRef={focusedTrack as TrackReference} className="!h-full !w-full object-contain" />
        <div className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-black/55 px-2 py-1 text-xs text-white">
          {(focusedTrack.participant.name || focusedTrack.participant.identity)}님의 화면
        </div>
        <div className="absolute right-2 top-2 flex gap-1.5">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); void toggleScreenShareFullscreen(stageRef.current); }}
            className="rounded-md bg-black/50 p-1.5 text-white opacity-0 transition-opacity hover:bg-black/70 group-hover/stage:opacity-100"
            title="전체화면"
            aria-label="전체화면"
          >
            <Maximize2 size={16} />
          </button>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onClose(); }}
            className="rounded-md bg-black/50 p-1.5 text-white opacity-0 transition-opacity hover:bg-black/70 group-hover/stage:opacity-100"
            title="공유 화면 닫기"
            aria-label="공유 화면 닫기"
          >
            <X size={16} />
          </button>
        </div>
      </div>
      {/* 썸네일 스트립 — 공유 2개 이상일 때만 (빠른 전환) */}
      {shareTracks.length > 1 && (
        <div className="flex shrink-0 gap-2 overflow-x-auto border-t border-[#202225] p-2">
          {shareTracks.map((tr) => {
            const sid = tr.publication?.trackSid ?? tr.participant.identity;
            const isFocused = sid === viewing;
            return (
              <button
                key={sid}
                type="button"
                onClick={() => onSelect(sid)}
                className={`relative aspect-video h-16 shrink-0 overflow-hidden rounded-md transition-shadow ${isFocused ? 'ring-2 ring-green-500' : 'opacity-70 hover:opacity-100'}`}
                title={tr.participant.name || tr.participant.identity}
              >
                <VideoTrack trackRef={tr as TrackReference} className="!h-full !w-full object-cover" />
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
