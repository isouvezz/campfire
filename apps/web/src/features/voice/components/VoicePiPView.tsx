'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Track } from 'livekit-client';
import { Mic, MicOff, Video as VideoIcon, VideoOff, Maximize2, X } from 'lucide-react';
import { VideoTrack, useTracks, useLocalParticipant, useParticipants } from '@livekit/components-react';
import { useToast } from '@/components/ui/Toast';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useCameraStore } from '@/features/camera/store';
import type { PipPosition } from '@/lib/media-settings';
import {
  clampPipPosition,
  clampPipWidth,
  exceedsDragThreshold,
  getPipDefaultPosition,
  isVisibleScreenShareTrack,
  pipDefaultWidth,
} from '@/features/video/components/_lib';
import {
  getVoicePipPosition,
  saveVoicePipPosition,
  getVoicePipWidth,
  saveVoicePipWidth,
} from '../lib/pip-position';

/** 강의 PiPView와 동일 패턴의 viewport adapter. */
function getWindowViewport() {
  return { width: window.innerWidth, height: window.innerHeight };
}

/**
 * 음성 채널용 드래그·리사이즈 미니 영상 PiP — 강의 PiPView를 음성 룸에 맞춰 이식한 자체 사본.
 * 강의 PiP와 별도 localStorage 키(voice-pip:position / voice-pip:width)를 사용해 충돌하지 않는다.
 * 얼굴 오버레이·출석 보고 등 강의 전용 기능은 제거.
 *
 * VoiceRoom은 AppShell의 hidden 호스트 안에 마운트되므로, 이 PiP는 document.body로 portal해
 * 부모의 display:none을 벗어난다(MobileCallBar가 슬롯으로 portal하는 것과 동일 의도).
 */
export function VoicePiPView({ onMaximize, onClose }: { onMaximize: () => void; onClose: () => void }) {
  const { localParticipant } = useLocalParticipant();
  const participants = useParticipants();
  const isMuted = !localParticipant.isMicrophoneEnabled;
  const isCamOff = !localParticipant.isCameraEnabled;
  const camTrack = localParticipant.getTrackPublication(Track.Source.Camera);
  const { toast: pipToast } = useToast();
  const [confirmLeave, setConfirmLeave] = useState(false);

  async function handlePipToggleMic() {
    try {
      await localParticipant.setMicrophoneEnabled(!localParticipant.isMicrophoneEnabled);
    } catch (err) {
      console.error('voice pip toggle mic failed:', err);
      pipToast('마이크를 변경할 수 없습니다', 'error');
    }
  }

  async function handlePipToggleCam() {
    const next = !localParticipant.isCameraEnabled;
    try {
      await localParticipant.setCameraEnabled(next);
      useCameraStore.getState().setRoomCameraOn(next);
    } catch (err) {
      console.error('voice pip toggle cam failed:', err);
      pipToast('카메라를 변경할 수 없습니다', 'error');
    }
  }

  // 활성 화면공유 트랙 — 첫 visible 1개만 PiP 위에 stack.
  const screenShareTracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }]);
  const activeShareRef = screenShareTracks.find((t) => isVisibleScreenShareTrack(t, Track.Source.ScreenShare));

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [position, setPosition] = useState<PipPosition | null>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);
  // document.body portal은 클라이언트에서만 — SSR/hydration mismatch 방지.
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);

  // 초기 width 복원: 저장값(clamp) → 뷰포트 기반 default.
  useEffect(() => {
    const viewport = getWindowViewport();
    const min = pipDefaultWidth(viewport);
    const saved = getVoicePipWidth();
    setWidth(saved ? clampPipWidth(saved, viewport, min) : min);
  }, []);

  // 테두리 드래그 리사이즈 — 가로폭만 조정.
  const resizeRef = useRef<{ startX: number; startWidth: number; rightEdge: number; anchorRight: boolean } | null>(null);
  const pendingWidthRef = useRef<number | null>(null);

  function onResizeDown(e: React.PointerEvent<HTMLDivElement>, anchorRight: boolean) {
    e.stopPropagation();
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    resizeRef.current = { startX: e.clientX, startWidth: rect.width, rightEdge: rect.right, anchorRight };
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
  }

  function onResizeMove(e: React.PointerEvent<HTMLDivElement>) {
    const rs = resizeRef.current;
    if (!rs) return;
    if (e.buttons === 0) {
      resizeRef.current = null;
      setIsDragging(false);
      return;
    }
    e.stopPropagation();
    const dx = e.clientX - rs.startX;
    const viewport = getWindowViewport();
    const min = pipDefaultWidth(viewport);
    const newWidth = clampPipWidth(rs.anchorRight ? rs.startWidth - dx : rs.startWidth + dx, viewport, min);
    pendingWidthRef.current = newWidth;
    setWidth(newWidth);
    if (rs.anchorRight) {
      setPosition((prev) => prev ? { x: rs.rightEdge - newWidth, y: prev.y } : prev);
    }
  }

  function onResizeUp(e: React.PointerEvent<HTMLDivElement>) {
    const rs = resizeRef.current;
    resizeRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* 캡처 안 됐을 수도 */ }
    if (!rs) return;
    setIsDragging(false);
    if (pendingWidthRef.current != null) saveVoicePipWidth(pendingWidthRef.current);
    if (position) saveVoicePipPosition(position);
  }

  // 초기 위치 복원: 저장값 → 우측 하단 fallback.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const saved = getVoicePipPosition();
    const viewport = getWindowViewport();
    if (saved) {
      setPosition(clampPipPosition(saved, w, h, viewport));
      return;
    }
    // 데스크톱(우하단 기본): 강의 PiP보다 한 칸 위로 오프셋 — 강의+음성 동시 시 겹침 방지.
    // 모바일(우상단 기본 y=64): 추가 오프셋 시 헤더/상태바에 가려지므로 def 그대로(강의 PiP와 동일 위치).
    //   (강의+음성 동시는 단일 LiveKit 컨텍스트 정책상 불가하므로 모바일 겹침 회피 불필요.)
    const def = getPipDefaultPosition(w, h, viewport);
    const isMobile = viewport.width < 640;
    const pos = isMobile ? def : { x: def.x, y: def.y - h - 16 };
    setPosition(clampPipPosition(pos, w, h, viewport));
  }, []);

  // 창 리사이즈 시 viewport 밖으로 안 나가게 보정.
  useEffect(() => {
    function onResize() {
      const el = containerRef.current;
      if (!el) return;
      setPosition((prev) => prev ? clampPipPosition(prev, el.offsetWidth, el.offsetHeight, getWindowViewport()) : prev);
    }
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // 화면공유 트랙 mount 등으로 높이가 변하면 viewport 밖으로 넘어가는 케이스 보정.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      setPosition((prev) => prev ? clampPipPosition(prev, el.offsetWidth, el.offsetHeight, getWindowViewport()) : prev);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragRef.current = { startX: e.clientX, startY: e.clientY, originX: rect.left, originY: rect.top, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragRef.current;
    if (!ds) return;
    if (e.buttons === 0) {
      dragRef.current = null;
      if (ds.moved) setIsDragging(false);
      return;
    }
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
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* 캡처 안 됐을 수도 */ }
    if (ds?.moved) {
      setIsDragging(false);
      if (position) saveVoicePipPosition(position);
    }
  }

  const positioned = position
    ? { left: position.x, top: position.y }
    : { right: 16, bottom: 'max(80px, calc(env(safe-area-inset-bottom) + 64px))' as const };

  if (!mounted) return null;

  return createPortal(
    <div
      ref={containerRef}
      className={`fixed z-[45] w-48 select-none overflow-hidden rounded-lg border border-border dark:border-orange-500/40 bg-popover shadow-2xl sm:w-80 ${
        isDragging ? 'shadow-[0_20px_60px_-15px_rgba(0,0,0,0.6)] ring-2 ring-orange-500/40' : ''
      }`}
      style={width ? { ...positioned, width } : positioned}
    >
      {/* 메인 영상 = 드래그 이동 핸들. 화면공유 활성 시 공유화면 메인 + 본인 카메라 썸네일, 없으면 본인 카메라 메인. */}
      {activeShareRef && activeShareRef.publication ? (
        <div
          role="button"
          aria-label="화면공유 PiP 드래그 핸들"
          className={`relative w-full bg-black ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          style={{ aspectRatio: '16 / 9', touchAction: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          <VideoTrack
            trackRef={{
              participant: activeShareRef.participant,
              publication: activeShareRef.publication,
              source: activeShareRef.source,
            }}
            className="h-full w-full object-contain"
          />
          <div className="pointer-events-none absolute left-2 top-2 flex items-center rounded-full bg-black/60 px-2 py-0.5">
            <span className="text-[10px] text-white">화면공유</span>
          </div>
          <div className="pointer-events-none absolute bottom-2 right-2 w-28 overflow-hidden rounded-md border border-zinc-600/60 bg-zinc-900 shadow-lg" style={{ aspectRatio: '16 / 9' }}>
            {camTrack?.track && !isCamOff ? (
              <VideoTrack
                trackRef={{ participant: localParticipant, publication: camTrack, source: Track.Source.Camera }}
                className="h-full w-full object-cover -scale-x-100"
              />
            ) : (
              <div className="flex h-full items-center justify-center">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-zinc-700 text-xs font-bold text-zinc-300">
                  {localParticipant.name?.charAt(0) ?? '?'}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          role="button"
          aria-label="PiP 드래그 핸들"
          className={`relative bg-zinc-800 ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          style={{ aspectRatio: '16 / 9', touchAction: 'none' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        >
          {camTrack?.track && !isCamOff ? (
            <VideoTrack
              trackRef={{ participant: localParticipant, publication: camTrack, source: Track.Source.Camera }}
              className="h-full w-full object-cover -scale-x-100"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-zinc-500">
              <div className="text-center">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-zinc-700 text-2xl font-bold text-zinc-300">
                  {localParticipant.name?.charAt(0) ?? '?'}
                </div>
                <div className="mt-2 text-xs">{participants.length}명 참여 중</div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 테두리 리사이즈 핸들 — 좌/우 테두리 + 하단 모서리. */}
      <div className="absolute inset-y-0 right-0 z-20 w-2.5 cursor-ew-resize" style={{ touchAction: 'none' }} role="separator" aria-label="크기 조절 (오른쪽 테두리)" onPointerDown={(e) => onResizeDown(e, false)} onPointerMove={onResizeMove} onPointerUp={onResizeUp} onPointerCancel={onResizeUp} />
      <div className="absolute inset-y-0 left-0 z-20 w-2.5 cursor-ew-resize" style={{ touchAction: 'none' }} role="separator" aria-label="크기 조절 (왼쪽 테두리)" onPointerDown={(e) => onResizeDown(e, true)} onPointerMove={onResizeMove} onPointerUp={onResizeUp} onPointerCancel={onResizeUp} />
      <div className="absolute bottom-0 right-0 z-20 h-3.5 w-3.5 cursor-nwse-resize" style={{ touchAction: 'none' }} aria-hidden onPointerDown={(e) => onResizeDown(e, false)} onPointerMove={onResizeMove} onPointerUp={onResizeUp} onPointerCancel={onResizeUp} />
      <div className="absolute bottom-0 left-0 z-20 h-3.5 w-3.5 cursor-nesw-resize" style={{ touchAction: 'none' }} aria-hidden onPointerDown={(e) => onResizeDown(e, true)} onPointerMove={onResizeMove} onPointerUp={onResizeUp} onPointerCancel={onResizeUp} />

      <div className="flex items-center justify-between px-3 py-2">
        <div className="min-w-0 truncate text-xs text-muted-foreground"><span className="hidden sm:inline">음성 참여중 </span>{participants.length}명</div>
        <div className="flex gap-1">
          <button
            onClick={() => { void handlePipToggleMic(); }}
            className={`flex items-center justify-center rounded p-1.5 ${isMuted ? 'bg-red-600 text-white' : 'bg-control text-muted-foreground hover:bg-control-strong hover:text-foreground-strong dark:text-hover-foreground dark:hover:text-hover-foreground'}`}
            title={isMuted ? '마이크 켜기' : '마이크 끄기'}
          >
            {isMuted ? <MicOff size={14} /> : <Mic size={14} />}
          </button>
          <button
            onClick={() => { void handlePipToggleCam(); }}
            className={`flex items-center justify-center rounded p-1.5 ${isCamOff ? 'bg-control text-muted-foreground' : 'bg-control text-muted-foreground hover:bg-control-strong hover:text-foreground-strong dark:text-hover-foreground dark:hover:text-hover-foreground'}`}
            title={isCamOff ? '카메라 켜기' : '카메라 끄기'}
          >
            {isCamOff ? <VideoOff size={14} /> : <VideoIcon size={14} />}
          </button>
          <button onClick={onMaximize} className="flex items-center justify-center rounded bg-control p-1.5 text-muted-foreground hover:bg-control-strong hover:text-foreground-strong dark:text-hover-foreground dark:hover:text-hover-foreground" title="채널로 이동">
            <Maximize2 size={14} />
          </button>
          <button onClick={() => setConfirmLeave(true)} className="flex items-center justify-center rounded bg-red-600 p-1.5 text-white hover:bg-red-500" title="퇴장">
            <X size={14} />
          </button>
        </div>
      </div>
      {confirmLeave && (
        <ConfirmDialog
          message="음성 채널에서 나가시겠습니까?"
          confirmLabel="나가기"
          onConfirm={() => { setConfirmLeave(false); onClose(); }}
          onCancel={() => setConfirmLeave(false)}
        />
      )}
    </div>,
    document.body,
  );
}
