'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PhoneOff } from 'lucide-react';
import { clampPipPosition, getPipDefaultPosition } from '@/features/video/components/_lib';
import type { PipPosition } from '@/lib/media-settings';
import { getVoicePipPosition, saveVoicePipPosition } from '../lib/pip-position';

const DRAG_THRESHOLD = 4;
const MARGIN = 12;

interface VoicePiPProps {
  channelName: string;
  onLeave: () => void;
  /** 화상 채널 뷰로 복귀. */
  onReturn: () => void;
  /** 화면공유 활성 여부 — AppShell이 보유한 권위 상태(PiP 리마운트·전환에도 유지). 활성 시 영상 확장. */
  screenShareActive: boolean;
}

/**
 * 적응형 화상 PiP — 접속 중 다른 채널 볼 때. 평소 컴팩트 바, 화면공유 시 영상 확장.
 * 셸은 위치/드래그/복귀/퇴장만 담당하고, 마이크·영상은 LiveKit 컨텍스트(VoicePiPContent)가
 * #vc-pip-slot에 portal한다.
 */
export function VoicePiP({ channelName, onLeave, onReturn, screenShareActive }: VoicePiPProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);
  const movedRef = useRef(false);
  const [pos, setPos] = useState<PipPosition | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  // expanded는 AppShell의 권위 상태에서 파생 — voice-screenshare-changed는 전환에만 발화하므로,
  // 이미 공유 중일 때 PiP가 새로 마운트되면 로컬 리스너만으론 stale 컴팩트가 된다(prop이 mount부터 정확).
  const expanded = screenShareActive;

  // expanded 전환으로 #vc-pip-slot이 다른 노드로 옮겨간 뒤(커밋 후) 콘텐츠가 새 슬롯을 재취득하도록 알림.
  useEffect(() => {
    const t = setTimeout(() => window.dispatchEvent(new Event('vc-grid-slot-changed')), 0);
    return () => clearTimeout(t);
  }, [expanded]);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const saved = getVoicePipPosition();
    const w = el.offsetWidth, h = el.offsetHeight;
    setPos(saved ? clampPipPosition(saved, w, h, viewport, MARGIN) : getPipDefaultPosition(w, h, viewport, MARGIN));
  }, [expanded]);

  // 슬롯에 콘텐츠(마이크/영상)가 늦게 들어와 폭이 커지거나 창 크기가 바뀌면 화면 밖으로 나가지 않게 재클램프.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setPos((cur) => {
        if (!cur) return cur;
        return clampPipPosition(cur, el.offsetWidth, el.offsetHeight, { width: window.innerWidth, height: window.innerHeight }, MARGIN);
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    // 모든 pointerdown(버튼 위 포함)에서 리셋해야, 직전 드래그 후 첫 버튼 클릭이 movedRef로 막히지 않는다.
    movedRef.current = false;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!pos) return;
    if ((e.target as HTMLElement).closest('button')) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, originX: pos.x, originY: pos.y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragRef.current;
    if (!ds) return;
    const dx = e.clientX - ds.startX, dy = e.clientY - ds.startY;
    if (!ds.moved && Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return;
    if (!ds.moved) { ds.moved = true; movedRef.current = true; setIsDragging(true); }
    const el = containerRef.current;
    if (!el) return;
    setPos(clampPipPosition({ x: ds.originX + dx, y: ds.originY + dy }, el.offsetWidth, el.offsetHeight, { width: window.innerWidth, height: window.innerHeight }, MARGIN));
  }
  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragRef.current;
    dragRef.current = null;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* noop */ }
    if (ds?.moved) { setIsDragging(false); if (pos) saveVoicePipPosition(pos); }
  }
  function handleReturn() { if (!movedRef.current) onReturn(); }

  return (
    <div
      ref={containerRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={{ position: 'fixed', left: pos?.x ?? 0, top: pos?.y ?? 0, opacity: pos === null ? 0 : 1, pointerEvents: pos === null ? 'none' : undefined, touchAction: 'none' }}
      className={`z-40 select-none overflow-hidden rounded-xl border border-[#202225] bg-[#232428] shadow-2xl ${expanded ? 'w-64' : ''} ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
    >
      {expanded && (
        <div id="vc-pip-slot" onClick={handleReturn} className="relative aspect-video w-full bg-black" />
      )}
      <div className="flex items-center gap-2 px-3 py-2">
        <button type="button" onClick={handleReturn} className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-medium text-green-400 hover:text-green-300" title="화상 채널로 이동">
          <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-green-500" />
          <span className="truncate">🔊 {channelName}</span>
        </button>
        {!expanded && <div id="vc-pip-slot" className="flex items-center" />}
        <button type="button" onClick={onLeave} aria-label="퇴장" title="퇴장" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-600 text-white hover:bg-red-500">
          <PhoneOff size={14} />
        </button>
      </div>
    </div>
  );
}
