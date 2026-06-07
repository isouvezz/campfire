'use client';
import { useEffect, useRef, useState } from 'react';
import {
  useLocalParticipant,
  useParticipants,
  VideoTrack,
} from '@livekit/components-react';
import { Track } from 'livekit-client';
import { Mic, MicOff, Video as VideoIcon, VideoOff, Maximize2, X } from 'lucide-react';
import {
  clampPipPosition,
  getPipDefaultPosition,
  exceedsDragThreshold,
} from '@/features/video/components/_lib';
import type { PipPosition } from '@/lib/media-settings';
import { getCameraPipPosition, saveCameraPipPosition } from '@/features/camera/lib/pip-position';
import { LoungeViewport } from './LoungeViewport';
import type { Vec2 } from '../lib/geometry';
import type { RemotePositions } from '../controllers/RemoteCharactersController';
import type { AnimationState } from '../lib/animation-state';

interface Props {
  onExpand: () => void;
  onLeave: () => void;
  // 라운지 캔버스 mini render에 필요한 state — LoungeRoom에서 props로 전달
  myPosition: Vec2;
  remotePositions: RemotePositions;
  myAnimation: AnimationState;
  remoteAnimations: Map<string, AnimationState>;
  loungeRole: string;
  mapPreset?: string;
  mapCustom?: string | null;
  chatBubbles?: Map<string, { text: string; expiresAt: number }>;
  megaphoneOn?: boolean;
  remoteMegaphones?: Map<string, boolean>;
}

function getWindowViewport() {
  return { width: window.innerWidth, height: window.innerHeight };
}

/**
 * 라운지 PiP — 강의 PiPView와 동일 구조:
 *   [라운지 캔버스 (16:9, zoomedOut, no-interact)]
 *   [본인 카메라 (h-28 sm:h-48, OFF시 이니셜 placeholder)]
 *   [컨트롤바: 마이크 / 카메라 / 전체화면(라운지로 이동) / 퇴장]
 *
 * 드래그 + viewport clamp + ResizeObserver는 강의 PIP와 동일 패턴.
 */
export function LoungePiP({
  onExpand,
  onLeave,
  myPosition,
  remotePositions,
  myAnimation,
  remoteAnimations,
  loungeRole,
  mapPreset,
  mapCustom,
  chatBubbles,
  megaphoneOn,
  remoteMegaphones,
}: Props) {
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants();
  const isMuted = !localParticipant.isMicrophoneEnabled;
  const isCamOff = !localParticipant.isCameraEnabled;
  const camTrack = localParticipant.getTrackPublication(Track.Source.Camera);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<PipPosition | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const saved = getCameraPipPosition();
    if (saved) {
      setPosition(clampPipPosition(saved, w, h, getWindowViewport()));
      return;
    }
    setPosition(getPipDefaultPosition(w, h, getWindowViewport()));
  }, []);

  useEffect(() => {
    function onResize() {
      const el = containerRef.current;
      if (!el) return;
      setPosition((prev) => (prev ? clampPipPosition(prev, el.offsetWidth, el.offsetHeight, getWindowViewport()) : prev));
    }
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // element height 변화 시 자동 clamp (카메라 OFF↔ON, 화면공유 등 강의 PIP와 동일 패턴)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      setPosition((prev) => (prev ? clampPipPosition(prev, el.offsetWidth, el.offsetHeight, getWindowViewport()) : prev));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      originX: rect.left,
      originY: rect.top,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragRef.current;
    if (!ds) return;
    const dx = e.clientX - ds.startX;
    const dy = e.clientY - ds.startY;
    if (!ds.moved && !exceedsDragThreshold(dx, dy)) return;
    if (!ds.moved) {
      ds.moved = true;
      setIsDragging(true);
    }
    const el = containerRef.current;
    if (!el) return;
    setPosition(clampPipPosition({ x: ds.originX + dx, y: ds.originY + dy }, el.offsetWidth, el.offsetHeight, getWindowViewport()));
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragRef.current;
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* noop */ }
    if (ds?.moved) {
      setIsDragging(false);
      if (position) saveCameraPipPosition(position);
    }
  }

  const positioned = position
    ? { left: position.x, top: position.y }
    : { right: 16, bottom: 'max(80px, calc(env(safe-area-inset-bottom) + 64px))' };

  return (
    <div
      ref={containerRef}
      className={`fixed z-[45] w-48 select-none overflow-hidden rounded-lg border border-control bg-popover shadow-2xl sm:w-80 ${
        isDragging ? 'shadow-[0_20px_60px_-15px_rgba(0,0,0,0.6)] ring-2 ring-orange-500/40' : ''
      }`}
      style={positioned}
    >
      {/* 라운지 캔버스 — 16:9, zoomedOut으로 전체 맵 표시. 클릭/이동 핸들러 미전달 → 인터랙션 자동 disable. */}
      <div
        role="button"
        aria-label="라운지 PiP 드래그 핸들"
        className={`relative w-full bg-zinc-800 ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        style={{ aspectRatio: '16 / 9', touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <LoungeViewport
          myPosition={myPosition}
          remotePositions={remotePositions}
          myAnimation={myAnimation}
          remoteAnimations={remoteAnimations}
          loungeRole={loungeRole}
          zoomedOut
          mapPreset={mapPreset}
          mapCustom={mapCustom}
          chatBubbles={chatBubbles}
          megaphoneOn={megaphoneOn}
          remoteMegaphones={remoteMegaphones}
          hideCoordOverlay
        />
        <div className="pointer-events-none absolute left-2 top-2 flex items-center rounded-full bg-black/60 px-2 py-0.5">
          <span className="text-[10px] text-white">라운지</span>
        </div>
      </div>

      {/* 본인 카메라 영역 = 드래그 핸들 (강의 PIP와 동일 h-28 sm:h-48) */}
      <div
        role="button"
        aria-label="라운지 PiP 카메라 드래그 핸들"
        className={`relative h-28 bg-zinc-800 sm:h-48 ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ touchAction: 'none' }}
      >
        {camTrack?.track && !isCamOff ? (
          <VideoTrack
            trackRef={{ participant: localParticipant, publication: camTrack, source: Track.Source.Camera }}
            className="h-full w-full object-cover"
          />
        ) : (
          <div className="flex h-full items-center justify-center text-zinc-500">
            <div className="text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-zinc-700 text-2xl font-bold text-zinc-300">
                {localParticipant.name?.charAt(0) ?? '?'}
              </div>
              <div className="mt-2 text-xs">{participants.length}명 활동 중</div>
            </div>
          </div>
        )}
      </div>

      {/* 컨트롤바 — 강의 PIP와 동일 (마이크/카메라/전체화면/퇴장) */}
      <div className="flex items-center justify-between px-3 py-2">
        <div className="text-xs text-muted-foreground">{participants.length}명</div>
        <div className="flex gap-1">
          <button
            onClick={() => localParticipant.setMicrophoneEnabled(!localParticipant.isMicrophoneEnabled)}
            className={`rounded p-1.5 ${isMuted ? 'bg-red-600 text-white' : 'bg-control text-muted-foreground hover:bg-control-strong hover:text-foreground-strong dark:text-hover-foreground dark:hover:text-hover-foreground'}`}
            title={isMuted ? '마이크 켜기' : '마이크 끄기'}
          >
            {isMuted ? <MicOff size={14} /> : <Mic size={14} />}
          </button>
          <button
            onClick={() => localParticipant.setCameraEnabled(!localParticipant.isCameraEnabled)}
            className={`rounded p-1.5 ${isCamOff ? 'bg-control text-muted-foreground' : 'bg-control text-muted-foreground hover:bg-control-strong hover:text-foreground-strong dark:text-hover-foreground dark:hover:text-hover-foreground'}`}
            title={isCamOff ? '카메라 켜기' : '카메라 끄기'}
          >
            {isCamOff ? <VideoOff size={14} /> : <VideoIcon size={14} />}
          </button>
          <button onClick={onExpand} className="rounded bg-control p-1.5 text-hover-foreground hover:bg-control-strong" title="라운지로 이동">
            <Maximize2 size={14} />
          </button>
          <button onClick={onLeave} className="rounded bg-red-600 p-1.5 text-white hover:bg-red-500" title="퇴장">
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
