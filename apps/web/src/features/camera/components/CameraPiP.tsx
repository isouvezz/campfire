'use client';

import { useEffect, useRef, useState } from 'react';
import { useCameraStore } from '../store';
import { getCameraPipPosition, saveCameraPipPosition } from '../lib/pip-position';
import { clampPipPosition, getPipDefaultPosition } from '@/features/video/components/_lib';

// 강의 PiPView (VideoRoom.tsx)와 동일 사이즈로 통일 — 두 PiP 간 시각 일관성.
// 데스크톱: w-80 / h-48 = 320 / 192. 모바일: w-48 / h-28 = 192 / 112.
const SIZE_DESKTOP = { width: 320, height: 192 };
const SIZE_MOBILE = { width: 192, height: 112 };
const MARGIN = 16;

function getSize() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return SIZE_DESKTOP;
  return window.matchMedia('(min-width: 640px)').matches ? SIZE_DESKTOP : SIZE_MOBILE;
}

/**
 * 채팅 탭에서만 노출되는 본인 카메라 PiP.
 * - localStream null 또는 isInRoom true → 렌더 안 함
 *   (룸 안에서는 LiveKit publisher가 카메라 점유 + 룸 화면 PiP가 별도 노출)
 * - 우측 하단 default, 드래그로 이동 후 localStorage 저장
 */
export function CameraPiP() {
  const localStream = useCameraStore((s) => s.localStream);
  const isInRoom = useCameraStore((s) => s.isInRoom);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState(getSize);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);

  // viewport 사이즈 변화 시 반응형 (모바일 ↔ 데스크톱 break point)
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 640px)');
    const update = () => setSize(getSize());
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // 창 리사이즈 시 viewport 밖으로 안 넘어가게 보정 (강의 PiP와 동일 가드)
  useEffect(() => {
    function onResize() {
      setPos((prev) => {
        if (!prev) return prev;
        return clampPipPosition(prev, size.width, size.height, { width: window.innerWidth, height: window.innerHeight });
      });
    }
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [size]);

  useEffect(() => {
    if (videoRef.current && localStream) {
      videoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    const initial = getSize();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const saved = getCameraPipPosition();
    if (saved) {
      // 저장된 위치도 현재 viewport 안에 들도록 clamp (외부 모니터 → 노트북 등 리사이즈 후 진입 케이스)
      setPos(clampPipPosition(saved, initial.width, initial.height, viewport, MARGIN));
    } else {
      setPos(getPipDefaultPosition(initial.width, initial.height, viewport, MARGIN));
    }
  }, []);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!pos) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, originX: pos.x, originY: pos.y };
    setIsDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const next = { x: dragRef.current.originX + dx, y: dragRef.current.originY + dy };
    // 드래그 중에도 viewport 밖으로 안 넘어가게 clamp (강의 PiP와 동일 가드)
    setPos(clampPipPosition(next, size.width, size.height, { width: window.innerWidth, height: window.innerHeight }));
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!dragRef.current) return;
    if (pos) saveCameraPipPosition(pos);
    dragRef.current = null;
    setIsDragging(false);
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* noop */ }
  }

  if (!localStream || isInRoom) return null;

  return (
    <div
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      style={{
        position: 'fixed',
        left: pos?.x ?? 0,
        top: pos?.y ?? 0,
        width: size.width,
        height: size.height,
        opacity: pos === null ? 0 : 1,
      }}
      className={`z-[90] overflow-hidden rounded-lg border border-zinc-700 bg-[#232428] shadow-2xl ${
        isDragging
          ? 'cursor-grabbing shadow-[0_20px_60px_-15px_rgba(0,0,0,0.6)] ring-2 ring-orange-500/40'
          : 'cursor-grab'
      }`}
    >
      <video ref={videoRef} autoPlay muted playsInline className="h-full w-full object-cover" />
    </div>
  );
}
