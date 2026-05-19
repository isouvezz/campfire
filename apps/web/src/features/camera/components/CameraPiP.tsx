'use client';

import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { useCameraStore } from '../store';
import { getCameraPipPosition, saveCameraPipPosition } from '../lib/pip-position';
import { clampPipPosition, getPipDefaultPosition } from '@/features/video/components/_lib';

// 강의 PiPView (VideoRoom.tsx)와 동일 사이즈로 통일 — 두 PiP 간 시각 일관성.
const SIZE_DESKTOP = { width: 320, height: 192 };
const SIZE_MOBILE = { width: 192, height: 112 };
const MARGIN = 16;
// 드래그 임계값 — 이 이하 움직임은 클릭(=토글 등)으로 처리해서 우발적 드래그 방지.
const DRAG_THRESHOLD = 4;

function getSize() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return SIZE_DESKTOP;
  return window.matchMedia('(min-width: 640px)').matches ? SIZE_DESKTOP : SIZE_MOBILE;
}

/**
 * 채팅 탭에서만 노출되는 본인 카메라 PiP. 강의 PiPView와 디자인 통일.
 * - 카메라 ON: 본인 영상
 * - 카메라 OFF: 회색 원 + 이름 이니셜 placeholder (강의 PiP와 동일 패턴)
 * - 하단 컨트롤바: 카메라 토글 1개 (강의 패턴 미러)
 * - isInRoom 시 숨김 (강의 LiveKit publisher가 카메라 점유, 별도 PIP 노출)
 */
export function CameraPiP() {
  const { data: session } = useSession();
  const localStream = useCameraStore((s) => s.localStream);
  const isInRoom = useCameraStore((s) => s.isInRoom);
  const userEnabled = useCameraStore((s) => s.userEnabled);
  const localEnabled = useCameraStore((s) => s.localEnabled);
  const setUserEnabled = useCameraStore((s) => s.setUserEnabled);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState(getSize);
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number; moved: boolean } | null>(null);

  // viewport break point 반응형
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 640px)');
    const update = () => setSize(getSize());
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);

  // 창 리사이즈 시 viewport 밖 보정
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
      setPos(clampPipPosition(saved, initial.width, initial.height, viewport, MARGIN));
    } else {
      setPos(getPipDefaultPosition(initial.width, initial.height, viewport, MARGIN));
    }
  }, []);

  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!pos) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, originX: pos.x, originY: pos.y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragRef.current;
    if (!ds) return;
    const dx = e.clientX - ds.startX;
    const dy = e.clientY - ds.startY;
    if (!ds.moved && Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return;
    if (!ds.moved) {
      ds.moved = true;
      setIsDragging(true);
    }
    const next = { x: ds.originX + dx, y: ds.originY + dy };
    setPos(clampPipPosition(next, size.width, size.height, { width: window.innerWidth, height: window.innerHeight }));
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragRef.current;
    dragRef.current = null;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* noop */ }
    if (ds?.moved) {
      setIsDragging(false);
      if (pos) saveCameraPipPosition(pos);
    }
  }

  // isInRoom일 때는 강의 PiP가 별도 노출됨. 채팅 PiP 숨김.
  if (isInRoom) return null;

  const isCamOff = !userEnabled || !localEnabled;
  const userName = session?.user?.name ?? '';
  const initial = userName.charAt(0) || '?';
  // 비디오 영역 높이 — 강의 PiP와 일치 (h-28 sm:h-48 = 112/192). 컨트롤바 36px.
  const videoAreaHeight = size.height - 36;

  return (
    <div
      style={{
        position: 'fixed',
        left: pos?.x ?? 0,
        top: pos?.y ?? 0,
        width: size.width,
        opacity: pos === null ? 0 : 1,
      }}
      className={`z-[90] select-none overflow-hidden rounded-lg border border-zinc-700 bg-[#232428] shadow-2xl ${
        isDragging ? 'shadow-[0_20px_60px_-15px_rgba(0,0,0,0.6)] ring-2 ring-orange-500/40' : ''
      }`}
    >
      {/* 비디오 영역 = 드래그 핸들 */}
      <div
        role="button"
        aria-label="카메라 PiP 드래그 핸들"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        style={{ height: videoAreaHeight, touchAction: 'none' }}
        className={`relative bg-zinc-800 ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
      >
        {!isCamOff && localStream ? (
          <video ref={videoRef} autoPlay muted playsInline className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center text-zinc-500">
            <div className="text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-zinc-700 text-2xl font-bold text-zinc-300">
                {initial}
              </div>
              <div className="mt-2 text-xs">카메라 꺼짐</div>
            </div>
          </div>
        )}
      </div>

      {/* 하단 컨트롤바 — 강의 PIP 패턴: px-3 py-2 + 우측 정렬 버튼 */}
      <div className="flex h-9 items-center justify-end px-3">
        <button
          onClick={() => setUserEnabled(!userEnabled)}
          className={`rounded p-1.5 ${
            isCamOff
              ? 'bg-zinc-700 text-zinc-400 hover:bg-zinc-600'
              : 'bg-zinc-700 text-zinc-300 hover:bg-zinc-600'
          }`}
          title={isCamOff ? '카메라 켜기' : '카메라 끄기'}
          aria-label={isCamOff ? '카메라 켜기' : '카메라 끄기'}
        >
          {isCamOff ? <CameraOff size={14} /> : <Camera size={14} />}
        </button>
      </div>
    </div>
  );
}
